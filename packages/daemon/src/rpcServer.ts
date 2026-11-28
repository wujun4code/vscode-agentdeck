import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  NdjsonFrameDecoder,
  PROTOCOL_VERSION,
  createRpcError,
  createRpcNotification,
  createRpcRequest,
  createRpcSuccess,
  encodeRpcFrame,
  isProtocolCompatible,
  type AgentEngineId,
  type JsonRpcMessage,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type WorkspaceContextSnapshot,
} from '../../protocol/src/index';
import type { AgentDeckOrchestrator, ChannelReplySink } from './orchestrator';

interface ConnectedClient {
  id: string;
  socket: net.Socket;
  windowId?: string;
  workspacePath?: string;
  pendingRequests: Map<string | number, (res: JsonRpcResponse) => void>;
}

export class DaemonRpcServer {
  private server: net.Server | null = null;
  private readonly clients = new Map<string, ConnectedClient>();
  private clientSeq = 1;
  private reqSeq = 1;
  private replySink?: ChannelReplySink;

  constructor(
    private readonly socketPath: string,
    private readonly orchestrator: AgentDeckOrchestrator,
    private readonly onShutdownRequested?: () => void,
  ) {}

  attachChannelSink(sink: ChannelReplySink): void {
    this.replySink = sink;
  }

  async start(): Promise<void> {
    if (process.platform !== 'win32') {
      fs.mkdirSync(path.dirname(this.socketPath), { recursive: true });
      if (fs.existsSync(this.socketPath)) {
        fs.unlinkSync(this.socketPath);
      }
    }

    await new Promise<void>((resolve, reject) => {
      this.server = net.createServer((socket) => this.handleConnection(socket));
      this.server.on('error', reject);
      this.server.listen(this.socketPath, () => resolve());
    });
  }

  async stop(): Promise<void> {
    for (const client of this.clients.values()) {
      client.socket.destroy();
    }
    this.clients.clear();

    await new Promise<void>((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => resolve());
    });

    if (process.platform !== 'win32' && fs.existsSync(this.socketPath)) {
      fs.unlinkSync(this.socketPath);
    }
  }

  broadcast(method: string, params: Record<string, unknown>): void {
    const frame = encodeRpcFrame(createRpcNotification(method, params));
    for (const client of this.clients.values()) {
      if (!client.socket.destroyed) {
        client.socket.write(frame);
      }
    }
  }

  async requestWorkspaceContext(workspacePath: string): Promise<WorkspaceContextSnapshot | null> {
    const targetClient = Array.from(this.clients.values()).find(
      (c) => c.workspacePath === workspacePath,
    );
    if (!targetClient) {
      return null;
    }

    const id = `srv_${this.reqSeq++}`;
    return new Promise<WorkspaceContextSnapshot | null>((resolve) => {
      const timer = setTimeout(() => {
        targetClient.pendingRequests.delete(id);
        resolve(null);
      }, 4000);

      targetClient.pendingRequests.set(id, (res) => {
        clearTimeout(timer);
        resolve((res.result as WorkspaceContextSnapshot | null) ?? null);
      });

      targetClient.socket.write(encodeRpcFrame(createRpcRequest(id, 'workspace.getContext')));
    });
  }

  private handleConnection(socket: net.Socket): void {
    const client: ConnectedClient = {
      id: `cli_${this.clientSeq++}`,
      socket,
      pendingRequests: new Map(),
    };
    this.clients.set(client.id, client);

    const decoder = new NdjsonFrameDecoder();
    socket.setEncoding('utf8');

    socket.on('data', (chunk: string) => {
      const { messages } = decoder.push(chunk);
      for (const msg of messages) {
        void this.handleMessage(client, msg);
      }
    });

    socket.on('close', () => {
      this.clients.delete(client.id);
      if (client.windowId) {
        this.orchestrator.unregisterWorkspace(client.windowId);
      }
    });
  }

  private async handleMessage(client: ConnectedClient, msg: JsonRpcMessage): Promise<void> {
    if ('id' in msg && !('method' in msg)) {
      const pending = client.pendingRequests.get(msg.id);
      if (pending) {
        client.pendingRequests.delete(msg.id);
        pending(msg);
      }
      return;
    }

    if (!('method' in msg)) {
      return;
    }

    const req = msg as JsonRpcRequest;
    const isRequest = 'id' in req && req.id !== undefined;
    const params = req.params ?? {};

    const sendResult = (result: unknown) => {
      if (isRequest && !client.socket.destroyed) {
        client.socket.write(encodeRpcFrame(createRpcSuccess(req.id, result)));
      }
    };

    const sendError = (code: number, message: string, data?: unknown) => {
      if (isRequest && !client.socket.destroyed) {
        client.socket.write(encodeRpcFrame(createRpcError(req.id, code, message, data)));
      }
    };

    try {
      switch (req.method) {
        case 'handshake': {
          const clientVersion = String(params.protocolVersion ?? '0.0.0');
          const compatible = isProtocolCompatible(clientVersion, PROTOCOL_VERSION);
          sendResult({
            compatible,
            daemonProtocolVersion: PROTOCOL_VERSION,
            daemonPid: process.pid,
          });
          break;
        }

        case 'workspace.register': {
          const windowId = String(params.windowId ?? client.id);
          const rootPath = String(params.rootPath ?? '');
          const name = String(params.name ?? path.basename(rootPath));
          const gitBranch = typeof params.gitBranch === 'string' ? params.gitBranch : undefined;
          client.windowId = windowId;
          client.workspacePath = rootPath;
          const reg = await this.orchestrator.registerWorkspace({
            windowId,
            name,
            rootPath,
            gitBranch,
          });
          sendResult({ workspace: reg, snapshot: this.orchestrator.getStateSnapshot() });
          break;
        }

        case 'workspace.heartbeat': {
          if (client.windowId) {
            this.orchestrator.heartbeatWorkspace(client.windowId);
          }
          sendResult({ ok: true });
          break;
        }

        case 'state.get': {
          sendResult(this.orchestrator.getStateSnapshot());
          break;
        }

        case 'worktree.create': {
          const repoRoot = String(params.repoRoot ?? client.workspacePath ?? '');
          const taskName = String(params.taskName ?? '');
          const baseBranch = typeof params.baseBranch === 'string' ? params.baseBranch : undefined;
          const worktree = await this.orchestrator.createWorktreeForRepo(repoRoot, taskName, baseBranch);
          sendResult({ worktree });
          break;
        }

        case 'worktree.diff': {
          const cwd = String(params.cwd ?? client.workspacePath ?? '');
          const diff = await this.orchestrator.getDiffForPath(cwd);
          sendResult(diff);
          break;
        }

        case 'session.sendPrompt': {
          const prompt = String(params.prompt ?? '');
          const workspacePath = String(params.workspacePath ?? client.workspacePath ?? '');
          const worktreePath = String(params.worktreePath ?? workspacePath);
          const engine = (params.engine as AgentEngineId | undefined) ?? 'antigravity';
          const sessionId = typeof params.sessionId === 'string' ? params.sessionId : undefined;
          const attachContext = Boolean(params.attachContext);
          const session = await this.orchestrator.runAgentPrompt({
            prompt,
            engine,
            workspacePath,
            worktreePath,
            channel: 'vscode',
            existingSessionId: sessionId,
            attachContext,
          });
          sendResult({ session });
          break;
        }

        case 'session.stop': {
          const stopped = this.orchestrator.stopSession(String(params.sessionId ?? ''));
          sendResult({ stopped });
          break;
        }

        case 'session.markRead': {
          this.orchestrator.markSessionRead(String(params.sessionId ?? ''));
          sendResult({ ok: true });
          break;
        }

        case 'approval.resolve': {
          const decision = params.decision === 'approved' ? 'approved' : 'denied';
          const result = this.orchestrator.resolveApproval(
            {
              approvalId: String(params.approvalId ?? ''),
              decision,
              resolvedBy: 'vscode',
            },
            this.replySink,
          );
          sendResult(result);
          break;
        }

        case 'daemon.shutdown': {
          sendResult({ ok: true });
          setTimeout(() => this.onShutdownRequested?.(), 50);
          break;
        }

        default:
          sendError(-32601, `Method not found: ${req.method}`);
      }
    } catch (err) {
      sendError(-32000, (err as Error).message);
    }
  }
}

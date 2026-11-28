import { EventEmitter } from 'node:events';
import net from 'node:net';
import {
  NdjsonFrameDecoder,
  createRpcError,
  createRpcRequest,
  createRpcSuccess,
  encodeRpcFrame,
  type JsonRpcMessage,
  type JsonRpcNotification,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from '../../protocol/src/index';

export type ServerRequestHandler = (
  method: string,
  params?: Record<string, unknown>,
) => Promise<unknown>;

export class DaemonRpcClient extends EventEmitter {
  private socket: net.Socket | null = null;
  private readonly pending = new Map<
    string | number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private reqSeq = 1;
  private serverHandler?: ServerRequestHandler;

  constructor(private readonly socketPath: string) {
    super();
  }

  setServerRequestHandler(handler: ServerRequestHandler): void {
    this.serverHandler = handler;
  }

  get isConnected(): boolean {
    return Boolean(this.socket && !this.socket.destroyed);
  }

  async connect(timeoutMs = 3000): Promise<void> {
    if (this.isConnected) return;

    await new Promise<void>((resolve, reject) => {
      const socket = net.createConnection(this.socketPath);
      const decoder = new NdjsonFrameDecoder();
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.destroy();
          reject(new Error(`Timed out connecting to AgentDeck Daemon at ${this.socketPath}`));
        }
      }, timeoutMs);

      socket.setEncoding('utf8');

      socket.on('connect', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          this.socket = socket;
          this.emit('connected');
          resolve();
        }
      });

      socket.on('data', (chunk: string) => {
        const { messages } = decoder.push(chunk);
        for (const msg of messages) {
          void this.handleIncoming(msg);
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        } else {
          this.emit('error', err);
        }
      });

      socket.on('close', () => {
        this.socket = null;
        for (const [id, entry] of this.pending.entries()) {
          entry.reject(new Error('Connection closed before RPC response arrived'));
          this.pending.delete(id);
        }
        this.emit('disconnected');
      });
    });
  }

  disconnect(): void {
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.socket = null;
  }

  async call<T = unknown>(method: string, params?: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
    if (!this.socket || this.socket.destroyed) {
      throw new Error('AgentDeck Daemon is not connected.');
    }

    const id = `ext_${this.reqSeq++}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC call "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val as T);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      this.socket!.write(encodeRpcFrame(createRpcRequest(id, method, params)));
    });
  }

  private async handleIncoming(msg: JsonRpcMessage): Promise<void> {
    // Response to our outbound request
    if ('id' in msg && !('method' in msg)) {
      const res = msg as JsonRpcResponse;
      const entry = this.pending.get(res.id);
      if (!entry) return;
      this.pending.delete(res.id);
      if (res.error) {
        entry.reject(new Error(res.error.message));
      } else {
        entry.resolve(res.result);
      }
      return;
    }

    // Server-initiated request (e.g., workspace.getContext)
    if ('id' in msg && 'method' in msg) {
      const req = msg as JsonRpcRequest;
      if (!this.serverHandler) {
        this.socket?.write(encodeRpcFrame(createRpcError(req.id, -32601, 'No handler registered')));
        return;
      }
      try {
        const result = await this.serverHandler(req.method, req.params);
        this.socket?.write(encodeRpcFrame(createRpcSuccess(req.id, result)));
      } catch (err) {
        this.socket?.write(
          encodeRpcFrame(createRpcError(req.id, -32000, (err as Error).message)),
        );
      }
      return;
    }

    // Server notification broadcast
    const notif = msg as JsonRpcNotification;
    this.emit('notification', notif.method, notif.params ?? {});
  }
}

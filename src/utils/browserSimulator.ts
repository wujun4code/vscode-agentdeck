import {
  PROTOCOL_VERSION,
  createRpcNotification,
  encodeRpcFrame,
  type AgentAdapter,
  type AgentEvent,
  type AgentSession,
  type ApprovalRequest,
  type ChannelBinding,
  type DaemonStateSnapshot,
  type DiffFileSummary,
  type RunTurnInput,
  type WorkspaceContextSnapshot,
  type WorktreeInfo,
} from '../../packages/protocol/src/index';
import {
  buildAgyArgs,
  parseAgyStreamLine,
} from '../../packages/daemon/src/adapters/antigravityParser';
import {
  buildClaudeCodeArgs,
  parseClaudeCodeStreamLine,
} from '../../packages/daemon/src/adapters/claudeCodeParser';
import {
  buildCodexArgs,
  parseCodexStreamLine,
} from '../../packages/daemon/src/adapters/codexParser';
import {
  AgentDeckOrchestrator,
  type ChannelReplySink,
  type SessionStoreLike,
  type WorktreeService,
} from '../../packages/daemon/src/orchestrator';

export interface SimulatedTelegramMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: number;
  approval?: ApprovalRequest;
}

export interface WireLogEntry {
  id: string;
  timestamp: number;
  direction:
    | 'TG → Daemon'
    | 'Daemon → agy'
    | 'agy → Daemon'
    | 'Daemon → codex'
    | 'codex → Daemon'
    | 'Daemon → claude'
    | 'claude → Daemon'
    | 'Daemon → VS Code'
    | 'VS Code → Daemon';
  summary: string;
  payload: string;
}

class BrowserSessionStore implements SessionStoreLike {
  private bindings = new Map<string, ChannelBinding>();
  private sessions = new Map<string, AgentSession>();

  getBinding(key: string) {
    return this.bindings.get(key);
  }
  setBinding(binding: ChannelBinding) {
    this.bindings.set(binding.threadKey, binding);
  }
  listBindings() {
    return Array.from(this.bindings.values());
  }
  getSession(id: string) {
    return this.sessions.get(id);
  }
  upsertSession(session: AgentSession) {
    this.sessions.set(session.id, session);
  }
  listSessions() {
    return Array.from(this.sessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

const SAMPLE_DIFFS: Record<string, DiffFileSummary[]> = {
  default: [
    {
      filePath: 'src/middleware/authToken.ts',
      additions: 14,
      deletions: 4,
      status: 'modified',
      hunkPreview: [
        '@@ -38,10 +38,20 @@ export function verifySessionToken(payload: JwtPayload | null) {',
        '-  if (!payload || payload.exp < Date.now() / 1000) {',
        '-    throw new Error("Token expired");',
        '+  if (!payload || typeof payload.exp !== "number") {',
        '+    throw new AuthError("TOKEN_MALFORMED", 401);',
        '+  }',
        '+  const nowSec = Math.floor(Date.now() / 1000);',
        '+  if (payload.exp <= nowSec + CLOCK_SKEW_SEC) {',
        '+    throw new AuthError("TOKEN_EXPIRED", 401);',
        '   }',
        '   return payload;',
        ' }',
      ].join('\n'),
    },
    {
      filePath: 'src/middleware/authToken.test.ts',
      additions: 22,
      deletions: 0,
      status: 'added',
      hunkPreview: [
        '@@ -0,0 +1,22 @@',
        '+import test from "node:test";',
        '+import assert from "node:assert/strict";',
        '+import { verifySessionToken } from "./authToken";',
        '+',
        '+test("rejects missing exp claim with TOKEN_MALFORMED", () => {',
        '+  assert.throws(() => verifySessionToken({ sub: "u_1" }), /TOKEN_MALFORMED/);',
        '+});',
      ].join('\n'),
    },
  ],
};

class BrowserWorktreeService implements WorktreeService {
  private worktreesByRepo = new Map<string, WorktreeInfo[]>();
  private diffsByPath = new Map<string, DiffFileSummary[]>();

  seedRepo(repoRoot: string, branch: string): void {
    this.worktreesByRepo.set(repoRoot, [
      {
        id: `wt-main-${repoRoot.split('/').pop()}`,
        repoRoot,
        path: repoRoot,
        branch,
        isMain: true,
        createdAt: Date.now() - 3600_000,
        dirtyFilesCount: 0,
      },
    ]);
  }

  recordDiff(cwd: string, files: DiffFileSummary[]): void {
    this.diffsByPath.set(cwd, files);
  }

  async listWorktrees(repoRoot: string): Promise<WorktreeInfo[]> {
    return this.worktreesByRepo.get(repoRoot) ?? [];
  }

  async createWorktree(repoRoot: string, taskName: string): Promise<WorktreeInfo> {
    const slug = taskName
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const branch = slug.startsWith('agent/') ? slug : `agent/${slug}`;
    const repoName = repoRoot.split('/').pop() ?? 'repo';
    const wt: WorktreeInfo = {
      id: `wt-${slug}-${Date.now().toString(36).slice(-4)}`,
      repoRoot,
      path: `~/.agentdeck/worktrees/${repoName}/${slug}`,
      branch,
      isMain: false,
      createdAt: Date.now(),
      dirtyFilesCount: 0,
    };
    const existing = this.worktreesByRepo.get(repoRoot) ?? [];
    this.worktreesByRepo.set(repoRoot, [...existing, wt]);
    return wt;
  }

  async getDiffSummary(cwd: string): Promise<{ statText: string; files: DiffFileSummary[] }> {
    const files = this.diffsByPath.get(cwd) ?? [];
    if (files.length === 0) {
      return { statText: 'Working tree clean (no modified files yet).', files: [] };
    }
    const lines = files.map(
      (f) => `${f.filePath} | ${f.additions + f.deletions} +${f.additions} -${f.deletions}`,
    );
    return { statText: lines.join('\n'), files };
  }
}

class InteractiveAntigravityStreamAdapter implements AgentAdapter {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity CLI (agy)';

  constructor(
    private readonly onWire: (entry: Omit<WireLogEntry, 'id' | 'timestamp'>) => void,
    private readonly onDiffReady: (cwd: string, files: DiffFileSummary[]) => void,
  ) {}

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    const args = buildAgyArgs({
      prompt: input.prompt,
      conversationId: input.conversationId,
      contextPrefix: input.contextPrefix,
    });
    const convId = input.conversationId ?? `agy_conv_${Date.now().toString(36).slice(-5)}`;

    this.onWire({
      direction: 'Daemon → agy',
      summary: `spawn agy (${args.slice(0, 2).join(' ')})`,
      payload: `cwd=${input.cwd}\nargs=${JSON.stringify(args)}`,
    });

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        input.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true },
        );
      });

    const streamLines = [
      JSON.stringify({
        type: 'text_delta',
        conversation_id: convId,
        text: `已收到指令，正在工作区 ${input.cwd} 中分析「${input.prompt}」...\n`,
      }),
      JSON.stringify({
        type: 'tool_call',
        name: 'read_file',
        path: 'src/middleware/authToken.ts',
        summary: '检查 JWT exp 校验与错误分支',
      }),
      JSON.stringify({
        type: 'tool_call',
        name: 'edit_file',
        path: 'src/middleware/authToken.ts',
        summary: '补充 exp 类型守卫与 CLOCK_SKEW_SEC 容错',
      }),
      JSON.stringify({
        type: 'tool_call',
        name: 'create_file',
        path: 'src/middleware/authToken.test.ts',
        summary: '新增异常 exp 回归单元测试',
      }),
      JSON.stringify({
        type: 'approval_required',
        tool: 'run_shell',
        command: 'npm test -- src/middleware/authToken.test.ts',
        reason: '运行认证中间件单元测试验证改动',
        riskLevel: 'medium',
      }),
    ];

    for (const line of streamLines) {
      if (input.signal.aborted) {
        yield { type: 'error', message: '任务已被用户中断 (SIGINT)。' };
        return;
      }
      await wait(240);
      this.onWire({
        direction: 'agy → Daemon',
        summary: 'NDJSON stdout frame',
        payload: line,
      });

      const events = parseAgyStreamLine(line);
      for (const ev of events) {
        if (ev.type === 'file_modified') {
          this.onDiffReady(input.cwd, SAMPLE_DIFFS.default);
        }
        yield ev;
      }
    }

    if (input.signal.aborted) {
      yield { type: 'error', message: '任务已被用户中断 (SIGINT)。' };
      return;
    }

    await wait(220);
    const finalLine = JSON.stringify({
      type: 'done',
      conversation_id: convId,
      text: '已完成代码修改并执行回归测试（2/2 通过）。变更已同步到 VS Code 侧边栏，可点击 Diff 审查。',
    });
    this.onWire({
      direction: 'agy → Daemon',
      summary: 'NDJSON done frame',
      payload: finalLine,
    });
    for (const ev of parseAgyStreamLine(finalLine)) {
      if (ev.type === 'done' && ev.finalText) {
        yield { type: 'text_delta', text: `\n${ev.finalText}` };
      }
      yield ev;
    }
  }
}

class InteractiveCodexStreamAdapter implements AgentAdapter {
  readonly id = 'codex' as const;
  readonly displayName = 'OpenAI Codex CLI (codex)';

  constructor(
    private readonly onWire: (entry: Omit<WireLogEntry, 'id' | 'timestamp'>) => void,
    private readonly onDiffReady: (cwd: string, files: DiffFileSummary[]) => void,
  ) {}

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    const args = buildCodexArgs({
      prompt: input.prompt,
      conversationId: input.conversationId,
      contextPrefix: input.contextPrefix,
      sandboxMode: 'workspace-write',
    });
    const threadId = input.conversationId ?? `0199a213-81c0-7800-${Date.now().toString(16).slice(-8)}`;

    this.onWire({
      direction: 'Daemon → codex',
      summary: `spawn codex ${args.slice(0, 2).join(' ')}`,
      payload: `cwd=${input.cwd}\nargs=${JSON.stringify(args)}`,
    });

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        input.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true },
        );
      });

    const jsonlLines = [
      JSON.stringify({ type: 'thread.started', thread_id: threadId }),
      JSON.stringify({ type: 'turn.started' }),
      JSON.stringify({
        type: 'item.started',
        item: {
          id: 'item_1',
          type: 'command_execution',
          command: 'npm test -- src/middleware/authToken.test.ts',
          status: 'in_progress',
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'item_2',
          type: 'file_change',
          changes: [
            { path: 'src/middleware/authToken.ts', kind: 'update' },
            { path: 'src/middleware/authToken.test.ts', kind: 'update' },
          ],
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'item_3',
          type: 'agent_message',
          text: `[Codex thread ${threadId.slice(0, 8)}] 已按指令「${input.prompt}」在 ${input.cwd} 完成改动并验证通过，可直接在 VS Code Diff 面板审查。`,
        },
      }),
      JSON.stringify({
        type: 'turn.completed',
        usage: { input_tokens: 1840, output_tokens: 126 },
      }),
    ];

    for (const line of jsonlLines) {
      if (input.signal.aborted) {
        yield { type: 'error', message: 'Codex 任务已被用户中断 (SIGINT)。' };
        return;
      }
      await wait(220);
      this.onWire({
        direction: 'codex → Daemon',
        summary: 'JSONL stdout frame',
        payload: line,
      });

      const events = parseCodexStreamLine(line);
      for (const ev of events) {
        if (ev.type === 'file_modified') {
          this.onDiffReady(input.cwd, SAMPLE_DIFFS.default);
        }
        yield ev;
      }
    }
  }
}

class InteractiveClaudeCodeStreamAdapter implements AgentAdapter {
  readonly id = 'claude-code' as const;
  readonly displayName = 'Claude Code CLI (claude)';

  constructor(
    private readonly onWire: (entry: Omit<WireLogEntry, 'id' | 'timestamp'>) => void,
    private readonly onDiffReady: (cwd: string, files: DiffFileSummary[]) => void,
  ) {}

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    const args = buildClaudeCodeArgs({
      prompt: input.prompt,
      conversationId: input.conversationId,
      contextPrefix: input.contextPrefix,
      permissionMode: 'acceptEdits',
    });
    const sessionId = input.conversationId ?? `cc_sess_${Date.now().toString(36).slice(-6)}`;

    this.onWire({
      direction: 'Daemon → claude',
      summary: `spawn claude ${args.slice(0, 3).join(' ')}`,
      payload: `cwd=${input.cwd}\nargs=${JSON.stringify(args)}`,
    });

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        input.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true },
        );
      });

    const streamLines = [
      JSON.stringify({ type: 'system', subtype: 'init', session_id: sessionId }),
      JSON.stringify({
        type: 'assistant',
        session_id: sessionId,
        message: {
          content: [
            {
              type: 'text',
              text: `[Claude Code ${sessionId}] 正在 ${input.cwd} 分析「${input.prompt}」...\n`,
            },
            {
              type: 'tool_use',
              name: 'Edit',
              input: { file_path: 'src/middleware/authToken.ts' },
            },
            {
              type: 'tool_use',
              name: 'Write',
              input: { file_path: 'src/middleware/authToken.test.ts' },
            },
            {
              type: 'tool_use',
              name: 'Bash',
              input: { command: 'npm test -- src/middleware/authToken.test.ts' },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        session_id: sessionId,
        result: `[Claude Code] 已完成代码修复并验证单元测试全部通过，变更已同步到 VS Code Diff 审查面板。`,
      }),
    ];

    for (const line of streamLines) {
      if (input.signal.aborted) {
        yield { type: 'error', message: 'Claude Code 任务已被用户中断 (SIGINT)。' };
        return;
      }
      await wait(220);
      this.onWire({
        direction: 'claude → Daemon',
        summary: 'stream-json stdout frame',
        payload: line,
      });

      const events = parseClaudeCodeStreamLine(line);
      for (const ev of events) {
        if (ev.type === 'file_modified') {
          this.onDiffReady(input.cwd, SAMPLE_DIFFS.default);
        }
        if (ev.type === 'done' && ev.finalText) {
          yield { type: 'text_delta', text: `\n${ev.finalText}` };
        }
        yield ev;
      }
    }
  }
}

export class M1LiveSimulator {
  readonly orchestrator: AgentDeckOrchestrator;
  readonly worktreeService: BrowserWorktreeService;
  private readonly store: BrowserSessionStore;
  private telegramMessages: SimulatedTelegramMessage[] = [];
  private wireLogs: WireLogEntry[] = [];
  private listeners = new Set<() => void>();
  private msgSeq = 1;
  private sink: ChannelReplySink;

  constructor() {
    this.store = new BrowserSessionStore();
    this.worktreeService = new BrowserWorktreeService();
    this.worktreeService.seedRepo('/Users/dev/payments-api', 'main');
    this.worktreeService.seedRepo('/Users/dev/web-console', 'develop');

    const antigravityAdapter = new InteractiveAntigravityStreamAdapter(
      (entry) => this.pushWire(entry),
      (cwd, files) => this.worktreeService.recordDiff(cwd, files),
    );
    const codexAdapter = new InteractiveCodexStreamAdapter(
      (entry) => this.pushWire(entry),
      (cwd, files) => this.worktreeService.recordDiff(cwd, files),
    );
    const claudeCodeAdapter = new InteractiveClaudeCodeStreamAdapter(
      (entry) => this.pushWire(entry),
      (cwd, files) => this.worktreeService.recordDiff(cwd, files),
    );

    this.orchestrator = new AgentDeckOrchestrator({
      allowedTelegramUserIds: ['19842201'],
      defaultEngine: 'antigravity',
      store: this.store,
      worktreeService: this.worktreeService,
      adapters: [antigravityAdapter, codexAdapter, claudeCodeAdapter],
      events: {
        onBroadcast: (method, params) => {
          this.pushWire({
            direction: 'Daemon → VS Code',
            summary: `RPC notify ${method}`,
            payload: encodeRpcFrame(createRpcNotification(method, params)).trim(),
          });
          this.notify();
        },
        requestWorkspaceContext: async (rootPath): Promise<WorkspaceContextSnapshot> => {
          this.pushWire({
            direction: 'VS Code → Daemon',
            summary: 'RPC result workspace.getContext',
            payload: JSON.stringify({
              rootPath,
              activeFile: 'src/middleware/authToken.ts',
              diagnosticsCount: 1,
            }),
          });
          return {
            windowId: 'vsc_a1b2',
            rootPath,
            activeFile: 'src/middleware/authToken.ts',
            selectionRange: { startLine: 38, endLine: 44 },
            selectionText: 'if (!payload || payload.exp < Date.now() / 1000) { throw new Error("Token expired"); }',
            diagnostics: [
              {
                file: 'src/middleware/authToken.ts',
                line: 39,
                column: 21,
                severity: 'error',
                message: "'payload.exp' is possibly 'undefined' (TS18048)",
                source: 'ts',
              },
            ],
            capturedAt: Date.now(),
          };
        },
      },
    });

    this.sink = {
      sendText: async (_target, text) => {
        const id = `tg_${this.msgSeq++}`;
        this.telegramMessages = [
          ...this.telegramMessages,
          { id, sender: 'bot', text, timestamp: Date.now() },
        ];
        this.notify();
        return id;
      },
      updateStream: async (target, text) => {
        if (target.messageId) {
          this.telegramMessages = this.telegramMessages.map((m) =>
            m.id === target.messageId ? { ...m, text } : m,
          );
          this.notify();
          return target.messageId;
        }
        const id = `tg_${this.msgSeq++}`;
        this.telegramMessages = [
          ...this.telegramMessages,
          { id, sender: 'bot', text, timestamp: Date.now() },
        ];
        this.notify();
        return id;
      },
      sendApprovalPrompt: async (_target, approval) => {
        const id = `tg_${this.msgSeq++}`;
        this.telegramMessages = [
          ...this.telegramMessages,
          {
            id,
            sender: 'bot',
            text: `Antigravity 请求执行 ${approval.toolName}：${approval.commandOrTarget}`,
            timestamp: Date.now(),
            approval: { ...approval },
          },
        ];
        this.notify();
      },
      markApprovalResolved: async (_target, approval) => {
        this.telegramMessages = this.telegramMessages.map((m) =>
          m.approval?.id === approval.id ? { ...m, approval: { ...approval } } : m,
        );
        this.notify();
      },
    };
  }

  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.orchestrator.setTelegramConnected(true);
    await this.orchestrator.registerWorkspace({
      windowId: 'vsc_a1b2',
      name: 'payments-api',
      rootPath: '/Users/dev/payments-api',
      gitBranch: 'main',
    });
    await this.orchestrator.registerWorkspace({
      windowId: 'vsc_c3d4',
      name: 'web-console',
      rootPath: '/Users/dev/web-console',
      gitBranch: 'develop',
    });

    this.pushWire({
      direction: 'VS Code → Daemon',
      summary: `RPC handshake (protocol ${PROTOCOL_VERSION})`,
      payload: JSON.stringify({
        jsonrpc: '2.0',
        id: 'ext_1',
        method: 'handshake',
        params: { protocolVersion: PROTOCOL_VERSION },
      }),
    });

    this.telegramMessages = [
      {
        id: `tg_${this.msgSeq++}`,
        sender: 'bot',
        text: 'AgentDeck 守护进程已就绪（Antigravity + Codex + Claude Code + 2 个 VS Code 窗口在线）。\n可直接发送指令，或试试 /agent claude、/agent codex、/worktree fix-jwt、/context。',
        timestamp: Date.now(),
      },
    ];
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private pushWire(entry: Omit<WireLogEntry, 'id' | 'timestamp'>): void {
    this.wireLogs = [
      {
        ...entry,
        id: `wire_${this.msgSeq++}`,
        timestamp: Date.now(),
      },
      ...this.wireLogs,
    ].slice(0, 40);
    this.notify();
  }

  getState(): {
    snapshot: DaemonStateSnapshot;
    telegramMessages: SimulatedTelegramMessage[];
    wireLogs: WireLogEntry[];
  } {
    return {
      snapshot: this.orchestrator.getStateSnapshot(),
      telegramMessages: this.telegramMessages,
      wireLogs: this.wireLogs,
    };
  }

  async sendFromTelegram(text: string, userId = '19842201'): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;

    this.telegramMessages = [
      ...this.telegramMessages,
      { id: `tg_${this.msgSeq++}`, sender: 'user', text: trimmed, timestamp: Date.now() },
    ];
    this.pushWire({
      direction: 'TG → Daemon',
      summary: `Telegram message (${userId})`,
      payload: JSON.stringify({ chatId: 'chat_19842201', userId, text: trimmed }),
    });
    this.notify();

    await this.orchestrator.handleIncomingChannelMessage(
      {
        channel: 'telegram',
        userId,
        username: 'dev_owner',
        chatId: 'chat_19842201',
        text: trimmed,
        timestamp: Date.now(),
      },
      this.sink,
    );
  }

  resolveApproval(approvalId: string, decision: 'approved' | 'denied', resolvedBy: 'telegram' | 'vscode'): void {
    this.pushWire({
      direction: resolvedBy === 'vscode' ? 'VS Code → Daemon' : 'TG → Daemon',
      summary: `approval.resolve (${decision})`,
      payload: JSON.stringify({ approvalId, decision, resolvedBy }),
    });
    this.orchestrator.resolveApproval({ approvalId, decision, resolvedBy }, this.sink);
    this.notify();
  }

  async createWorktreeFromVsCode(repoRoot: string, taskName: string): Promise<void> {
    this.pushWire({
      direction: 'VS Code → Daemon',
      summary: `RPC worktree.create (${taskName})`,
      payload: JSON.stringify({ repoRoot, taskName }),
    });
    await this.orchestrator.createWorktreeForRepo(repoRoot, taskName);
    this.notify();
  }

  async getDiffs(cwd: string): Promise<DiffFileSummary[]> {
    const res = await this.orchestrator.getDiffForPath(cwd);
    return res.files;
  }
}

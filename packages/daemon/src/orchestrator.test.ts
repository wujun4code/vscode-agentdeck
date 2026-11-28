import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AgentAdapter,
  AgentEvent,
  AgentSession,
  ApprovalRequest,
  ChannelBinding,
  DiffFileSummary,
  RunTurnInput,
  WorktreeInfo,
} from '../../protocol/src/index';
import {
  AgentDeckOrchestrator,
  type ChannelReplySink,
  type SessionStoreLike,
  type WorktreeService,
} from './orchestrator';

class InMemoryStore implements SessionStoreLike {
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
    return Array.from(this.sessions.values());
  }
}

class StubWorktreeService implements WorktreeService {
  created: WorktreeInfo[] = [];

  async listWorktrees(repoRoot: string): Promise<WorktreeInfo[]> {
    return [
      {
        id: 'wt-main',
        repoRoot,
        path: repoRoot,
        branch: 'main',
        isMain: true,
        createdAt: 1,
      },
    ];
  }

  async createWorktree(repoRoot: string, taskName: string): Promise<WorktreeInfo> {
    const wt: WorktreeInfo = {
      id: `wt-${taskName}`,
      repoRoot,
      path: `/tmp/worktrees/${taskName}`,
      branch: `agent/${taskName}`,
      isMain: false,
      createdAt: Date.now(),
    };
    this.created.push(wt);
    return wt;
  }

  async getDiffSummary(): Promise<{ statText: string; files: DiffFileSummary[] }> {
    return {
      statText: 'src/auth.ts | 14 +++++++---\n1 file changed',
      files: [{ filePath: 'src/auth.ts', additions: 10, deletions: 4, status: 'modified' }],
    };
  }
}

class FakeAntigravityAdapter implements AgentAdapter {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity CLI (Fake)';
  lastInput?: RunTurnInput;

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    this.lastInput = input;
    yield { type: 'conversation_id', conversationId: 'conv_agy_100' };
    yield { type: 'text_delta', text: 'Checking auth middleware...' };
    yield { type: 'tool_call', toolName: 'edit_file', summary: 'Update token check', filePath: 'src/auth.ts' };
    yield { type: 'file_modified', filePath: 'src/auth.ts' };
    yield {
      type: 'approval_needed',
      toolName: 'run_shell',
      commandOrTarget: 'npm test -- auth.test.ts',
      reason: 'Run auth verification suite',
      riskLevel: 'medium',
    };
    yield { type: 'text_delta', text: ' All 12 auth tests passed.' };
    yield { type: 'done', conversationId: 'conv_agy_100' };
  }
}

test('AgentDeckOrchestrator blocks unauthorized Telegram users', async () => {
  const replies: string[] = [];
  const sink: ChannelReplySink = {
    async sendText(_t, text) {
      replies.push(text);
    },
  };

  const orchestrator = new AgentDeckOrchestrator({
    allowedTelegramUserIds: ['9001'],
    store: new InMemoryStore(),
    worktreeService: new StubWorktreeService(),
    adapters: [new FakeAntigravityAdapter()],
  });

  await orchestrator.handleIncomingChannelMessage(
    {
      channel: 'telegram',
      userId: '7777',
      chatId: 'c1',
      text: '/projects',
      timestamp: Date.now(),
    },
    sink,
  );

  assert.equal(replies.length, 1);
  assert.match(replies[0], /未授权/);
});

test('AgentDeckOrchestrator handles worktree creation, context injection, Antigravity run, and bidirectional VS Code approval', async () => {
  const replies: string[] = [];
  const approvalsSent: ApprovalRequest[] = [];
  const resolvedOnTelegram: ApprovalRequest[] = [];
  const broadcasts: string[] = [];

  const adapter = new FakeAntigravityAdapter();
  const store = new InMemoryStore();
  const wtService = new StubWorktreeService();

  const orchestrator = new AgentDeckOrchestrator({
    allowedTelegramUserIds: ['10001'],
    store,
    worktreeService: wtService,
    adapters: [adapter],
    events: {
      onBroadcast: (method) => broadcasts.push(method),
      requestWorkspaceContext: async (rootPath) => ({
        windowId: 'win-1',
        rootPath,
        activeFile: 'src/auth.ts',
        diagnostics: [
          {
            file: 'src/auth.ts',
            line: 42,
            column: 9,
            severity: 'error',
            message: 'Token exp missing null check',
          },
        ],
        capturedAt: Date.now(),
      }),
    },
  });

  await orchestrator.registerWorkspace({
    windowId: 'win-1',
    name: 'payments-api',
    rootPath: '/Users/dev/payments-api',
    gitBranch: 'main',
  });

  const sink: ChannelReplySink = {
    async sendText(_t, text) {
      replies.push(text);
    },
    async updateStream(_t, text, isFinal) {
      if (isFinal) replies.push(text);
      return 'tg_msg_1';
    },
    async sendApprovalPrompt(_t, approval) {
      approvalsSent.push(approval);
      // Simulate user clicking "Approve" in VS Code Extension side
      setTimeout(() => {
        orchestrator.resolveApproval(
          { approvalId: approval.id, decision: 'approved', resolvedBy: 'vscode' },
          sink,
        );
      }, 5);
    },
    async markApprovalResolved(_t, approval) {
      resolvedOnTelegram.push(approval);
    },
  };

  // 1. Create isolated worktree from Telegram
  await orchestrator.handleIncomingChannelMessage(
    { channel: 'telegram', userId: '10001', chatId: 'c1', text: '/worktree fix-jwt', timestamp: Date.now() },
    sink,
  );
  assert.equal(wtService.created.length, 1);
  assert.equal(wtService.created[0].branch, 'agent/fix-jwt');

  // 2. Request VS Code context attachment
  await orchestrator.handleIncomingChannelMessage(
    { channel: 'telegram', userId: '10001', chatId: 'c1', text: '/context', timestamp: Date.now() },
    sink,
  );

  // 3. Send natural instruction to Antigravity
  await orchestrator.handleIncomingChannelMessage(
    {
      channel: 'telegram',
      userId: '10001',
      chatId: 'c1',
      text: '修复当前报错并跑单测',
      timestamp: Date.now(),
    },
    sink,
  );

  assert.equal(adapter.lastInput?.cwd, '/tmp/worktrees/fix-jwt');
  assert.match(adapter.lastInput?.contextPrefix ?? '', /Token exp missing null check/);
  assert.equal(approvalsSent.length, 1);
  assert.equal(resolvedOnTelegram.length, 1);
  assert.equal(resolvedOnTelegram[0].resolvedBy, 'vscode');

  const snapshot = orchestrator.getStateSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.sessions[0].status, 'completed');
  assert.equal(snapshot.sessions[0].conversationId, 'conv_agy_100');
  assert.deepEqual(snapshot.sessions[0].modifiedFiles, ['src/auth.ts']);
  assert.ok(broadcasts.includes('approval.requested'));
  assert.ok(broadcasts.includes('approval.resolved'));

  // Duplicate approval resolution must be rejected cleanly
  const dup = orchestrator.resolveApproval({
    approvalId: approvalsSent[0].id,
    decision: 'denied',
    resolvedBy: 'telegram',
  });
  assert.equal(dup.ok, false);
});

class FakeCodexAdapter implements AgentAdapter {
  readonly id = 'codex' as const;
  readonly displayName = 'OpenAI Codex CLI (Fake)';
  lastPrompt?: string;

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    this.lastPrompt = input.prompt;
    yield { type: 'conversation_id', conversationId: '0199a213-81c0-7800-8aa1-bbab2a035a53' };
    yield { type: 'tool_call', toolName: 'file_update', summary: 'update src/auth.test.ts', filePath: 'src/auth.test.ts' };
    yield { type: 'file_modified', filePath: 'src/auth.test.ts' };
    yield { type: 'text_delta', text: 'Codex added 4 regression tests.' };
    yield { type: 'done', conversationId: '0199a213-81c0-7800-8aa1-bbab2a035a53' };
  }
}

test('AgentDeckOrchestrator switches between antigravity and codex via /agent command', async () => {
  const replies: string[] = [];
  const codex = new FakeCodexAdapter();
  const orchestrator = new AgentDeckOrchestrator({
    allowedTelegramUserIds: ['10001'],
    store: new InMemoryStore(),
    worktreeService: new StubWorktreeService(),
    adapters: [new FakeAntigravityAdapter(), codex],
  });

  await orchestrator.registerWorkspace({
    windowId: 'win-1',
    name: 'payments-api',
    rootPath: '/Users/dev/payments-api',
    gitBranch: 'main',
  });

  const sink: ChannelReplySink = {
    async sendText(_t, text) {
      replies.push(text);
    },
  };

  await orchestrator.handleIncomingChannelMessage(
    { channel: 'telegram', userId: '10001', chatId: 'c1', text: '/agent codex', timestamp: Date.now() },
    sink,
  );
  assert.match(replies[0], /codex/i);

  await orchestrator.handleIncomingChannelMessage(
    { channel: 'telegram', userId: '10001', chatId: 'c1', text: '补全回归测试', timestamp: Date.now() },
    sink,
  );

  assert.equal(codex.lastPrompt, '补全回归测试');
  const snapshot = orchestrator.getStateSnapshot();
  assert.equal(snapshot.sessions[0].engine, 'codex');
  assert.equal(snapshot.sessions[0].conversationId, '0199a213-81c0-7800-8aa1-bbab2a035a53');
  assert.deepEqual(snapshot.sessions[0].modifiedFiles, ['src/auth.test.ts']);
});

class FakeClaudeCodeAdapter implements AgentAdapter {
  readonly id = 'claude-code' as const;
  readonly displayName = 'Claude Code CLI (Fake)';
  lastPrompt?: string;

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    this.lastPrompt = input.prompt;
    yield { type: 'conversation_id', conversationId: 'cc_sess_abc123' };
    yield { type: 'tool_call', toolName: 'Edit', summary: 'src/auth.ts', filePath: 'src/auth.ts' };
    yield { type: 'file_modified', filePath: 'src/auth.ts' };
    yield { type: 'text_delta', text: 'Claude Code refactored verifySessionToken.' };
    yield { type: 'done', conversationId: 'cc_sess_abc123' };
  }
}

test('AgentDeckOrchestrator switches to claude-code via /agent claude command', async () => {
  const replies: string[] = [];
  const claude = new FakeClaudeCodeAdapter();
  const orchestrator = new AgentDeckOrchestrator({
    allowedTelegramUserIds: ['10001'],
    store: new InMemoryStore(),
    worktreeService: new StubWorktreeService(),
    adapters: [new FakeAntigravityAdapter(), new FakeCodexAdapter(), claude],
  });

  await orchestrator.registerWorkspace({
    windowId: 'win-1',
    name: 'payments-api',
    rootPath: '/Users/dev/payments-api',
    gitBranch: 'main',
  });

  const sink: ChannelReplySink = {
    async sendText(_t, text) {
      replies.push(text);
    },
  };

  await orchestrator.handleIncomingChannelMessage(
    { channel: 'telegram', userId: '10001', chatId: 'c1', text: '/agent claude', timestamp: Date.now() },
    sink,
  );
  assert.match(replies[0], /claude-code/i);

  await orchestrator.handleIncomingChannelMessage(
    { channel: 'telegram', userId: '10001', chatId: 'c1', text: '重构 JWT 校验函数', timestamp: Date.now() },
    sink,
  );

  assert.equal(claude.lastPrompt, '重构 JWT 校验函数');
  const snapshot = orchestrator.getStateSnapshot();
  assert.equal(snapshot.sessions[0].engine, 'claude-code');
  assert.equal(snapshot.sessions[0].conversationId, 'cc_sess_abc123');
  assert.deepEqual(snapshot.sessions[0].modifiedFiles, ['src/auth.ts']);
});


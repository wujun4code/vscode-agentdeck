import {
  PROTOCOL_VERSION,
  type AgentAdapter,
  type AgentEngineId,
  type AgentSession,
  type ApprovalDecision,
  type ApprovalRequest,
  type ChannelBinding,
  type ChannelId,
  type DaemonStateSnapshot,
  type DiffFileSummary,
  type IncomingChannelMessage,
  type WorkspaceContextSnapshot,
  type WorkspaceRegistration,
  type WorktreeInfo,
} from '../../protocol/src/index';

export interface WorktreeService {
  listWorktrees(repoRoot: string): Promise<WorktreeInfo[]>;
  createWorktree(repoRoot: string, taskName: string, baseBranch?: string): Promise<WorktreeInfo>;
  getDiffSummary(cwd: string): Promise<{ statText: string; files: DiffFileSummary[] }>;
}

export interface SessionStoreLike {
  getBinding(threadKey: string): ChannelBinding | undefined;
  setBinding(binding: ChannelBinding): void;
  listBindings(): ChannelBinding[];
  getSession(sessionId: string): AgentSession | undefined;
  upsertSession(session: AgentSession): void;
  listSessions(): AgentSession[];
}

export interface ChannelReplySink {
  sendText(target: { chatId: string; topicId?: string }, text: string): Promise<string | void>;
  updateStream?(
    target: { chatId: string; topicId?: string; messageId?: string },
    text: string,
    isFinal: boolean,
  ): Promise<string | void>;
  sendApprovalPrompt?(
    target: { chatId: string; topicId?: string },
    approval: ApprovalRequest,
  ): Promise<void>;
  markApprovalResolved?(
    target: { chatId: string; topicId?: string },
    approval: ApprovalRequest,
  ): Promise<void>;
}

export interface OrchestratorEvents {
  onBroadcast?: (method: string, params: Record<string, unknown>) => void;
  requestWorkspaceContext?: (workspacePath: string) => Promise<WorkspaceContextSnapshot | null>;
}

interface PendingApprovalEntry {
  request: ApprovalRequest;
  target?: { chatId: string; topicId?: string };
  resolve: (decision: 'approved' | 'denied') => void;
}

export function formatWorkspaceContextPrefix(ctx: WorkspaceContextSnapshot): string {
  const parts: string[] = [`[VS Code Workspace Context]`, `Root: ${ctx.rootPath}`];
  if (ctx.activeFile) {
    parts.push(`Active file: ${ctx.activeFile}`);
  }
  if (ctx.selectionText) {
    const range = ctx.selectionRange
      ? ` (lines ${ctx.selectionRange.startLine}-${ctx.selectionRange.endLine})`
      : '';
    parts.push(`Selected code${range}:\n\`\`\`\n${ctx.selectionText.slice(0, 1500)}\n\`\`\``);
  }
  if (ctx.diagnostics.length > 0) {
    const diagLines = ctx.diagnostics
      .slice(0, 10)
      .map((d) => `- [${d.severity.toUpperCase()}] ${d.file}:${d.line}:${d.column} ${d.message}`);
    parts.push(`Problems / Diagnostics:\n${diagLines.join('\n')}`);
  }
  return parts.join('\n');
}

export function makeThreadKey(channel: ChannelId, chatId: string, topicId?: string): string {
  return topicId ? `${channel}:${chatId}:${topicId}` : `${channel}:${chatId}`;
}

export class AgentDeckOrchestrator {
  private readonly workspaces = new Map<string, WorkspaceRegistration>();
  private readonly worktrees = new Map<string, WorktreeInfo>();
  private readonly adapters = new Map<AgentEngineId, AgentAdapter>();
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>();
  private readonly approvalHistory: ApprovalRequest[] = [];
  private readonly startedAt = Date.now();
  private telegramConnected = false;
  private idCounter = 1;

  constructor(
    private readonly options: {
      allowedTelegramUserIds: string[];
      defaultEngine?: AgentEngineId;
      store: SessionStoreLike;
      worktreeService: WorktreeService;
      adapters: AgentAdapter[];
      events?: OrchestratorEvents;
    },
  ) {
    for (const adapter of options.adapters) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  private nextId(prefix: string): string {
    this.idCounter += 1;
    return `${prefix}_${Date.now().toString(36)}_${this.idCounter}`;
  }

  private broadcast(method: string, params: Record<string, unknown>): void {
    this.options.events?.onBroadcast?.(method, params);
  }

  setTelegramConnected(connected: boolean): void {
    this.telegramConnected = connected;
    this.broadcast('daemon.status', { telegramConnected: connected });
  }

  async registerWorkspace(input: {
    windowId: string;
    name: string;
    rootPath: string;
    gitBranch?: string;
  }): Promise<WorkspaceRegistration> {
    const now = Date.now();
    const reg: WorkspaceRegistration = {
      windowId: input.windowId,
      name: input.name,
      rootPath: input.rootPath,
      gitBranch: input.gitBranch,
      connectedAt: this.workspaces.get(input.windowId)?.connectedAt ?? now,
      lastHeartbeatAt: now,
    };
    this.workspaces.set(input.windowId, reg);

    const wts = await this.options.worktreeService.listWorktrees(input.rootPath);
    for (const wt of wts) {
      this.worktrees.set(wt.path, wt);
    }

    this.broadcast('workspace.updated', { workspace: reg, worktrees: wts });
    return reg;
  }

  unregisterWorkspace(windowId: string): void {
    if (this.workspaces.delete(windowId)) {
      this.broadcast('workspace.removed', { windowId });
    }
  }

  heartbeatWorkspace(windowId: string): void {
    const existing = this.workspaces.get(windowId);
    if (existing) {
      existing.lastHeartbeatAt = Date.now();
    }
  }

  getStateSnapshot(): DaemonStateSnapshot {
    return {
      protocolVersion: PROTOCOL_VERSION,
      daemonPid: typeof process !== 'undefined' ? process.pid : 0,
      startedAt: this.startedAt,
      workspaces: Array.from(this.workspaces.values()),
      worktrees: Array.from(this.worktrees.values()),
      sessions: this.options.store.listSessions(),
      approvals: [
        ...Array.from(this.pendingApprovals.values()).map((entry) => entry.request),
        ...this.approvalHistory.slice(-20),
      ],
      bindings: this.options.store.listBindings(),
      telegramConnected: this.telegramConnected,
    };
  }

  isAuthorizedTelegramUser(userId: string): boolean {
    if (this.options.allowedTelegramUserIds.length === 0) {
      return false;
    }
    return this.options.allowedTelegramUserIds.includes(String(userId));
  }

  async createWorktreeForRepo(repoRoot: string, taskName: string, baseBranch?: string): Promise<WorktreeInfo> {
    const wt = await this.options.worktreeService.createWorktree(repoRoot, taskName, baseBranch);
    this.worktrees.set(wt.path, wt);
    this.broadcast('worktree.created', { worktree: wt });
    return wt;
  }

  async getDiffForPath(cwd: string): Promise<{ statText: string; files: DiffFileSummary[] }> {
    return this.options.worktreeService.getDiffSummary(cwd);
  }

  markSessionRead(sessionId: string): void {
    const session = this.options.store.getSession(sessionId);
    if (session && session.unread) {
      session.unread = false;
      this.options.store.upsertSession(session);
      this.broadcast('session.updated', { session });
    }
  }

  stopSession(sessionId: string): boolean {
    const controller = this.activeAbortControllers.get(sessionId);
    if (!controller) {
      return false;
    }
    controller.abort();
    return true;
  }

  resolveApproval(
    decision: ApprovalDecision,
    sink?: ChannelReplySink,
  ): { ok: boolean; approval?: ApprovalRequest; reason?: string } {
    const entry = this.pendingApprovals.get(decision.approvalId);
    if (!entry) {
      return { ok: false, reason: 'Approval request not found or already resolved.' };
    }

    this.pendingApprovals.delete(decision.approvalId);
    entry.request.status = decision.decision;
    entry.request.resolvedBy = decision.resolvedBy;
    entry.request.resolvedAt = Date.now();
    this.approvalHistory.push(entry.request);

    const session = this.options.store.getSession(entry.request.sessionId);
    if (session && session.status === 'waiting_approval') {
      session.status = 'running';
      session.updatedAt = Date.now();
      this.options.store.upsertSession(session);
      this.broadcast('session.updated', { session });
    }

    this.broadcast('approval.resolved', { approval: entry.request });
    if (sink && entry.target && sink.markApprovalResolved) {
      void sink.markApprovalResolved(entry.target, entry.request);
    }

    entry.resolve(decision.decision);
    return { ok: true, approval: entry.request };
  }

  private resolveOrCreateBinding(msg: IncomingChannelMessage): ChannelBinding | null {
    const threadKey = makeThreadKey(msg.channel, msg.chatId, msg.topicId);
    const existing = this.options.store.getBinding(threadKey);
    if (existing) {
      return existing;
    }

    const firstWorkspace = Array.from(this.workspaces.values())[0];
    if (!firstWorkspace) {
      return null;
    }

    const created: ChannelBinding = {
      threadKey,
      channel: msg.channel,
      chatId: msg.chatId,
      topicId: msg.topicId,
      workspacePath: firstWorkspace.rootPath,
      worktreePath: firstWorkspace.rootPath,
      engine: this.options.defaultEngine ?? 'antigravity',
    };
    this.options.store.setBinding(created);
    return created;
  }

  async handleIncomingChannelMessage(msg: IncomingChannelMessage, sink: ChannelReplySink): Promise<void> {
    const target = { chatId: msg.chatId, topicId: msg.topicId };

    if (msg.channel === 'telegram' && !this.isAuthorizedTelegramUser(msg.userId)) {
      await sink.sendText(
        target,
        `⛔ 未授权访问 (User ID: ${msg.userId})。请将该 ID 加入 ~/.agentdeck/config.json 的 allowedUserIds。`,
      );
      return;
    }

    const text = msg.text.trim();
    if (!text) return;

    if (text.startsWith('/')) {
      await this.handleCommand(msg, text, sink);
      return;
    }

    const binding = this.resolveOrCreateBinding(msg);
    if (!binding) {
      await sink.sendText(target, '⚠️ 当前没有已连接的 VS Code 工作区。请先在电脑上打开 VS Code 并启用 AgentDeck 插件。');
      return;
    }

    await this.runAgentPrompt({
      prompt: text,
      engine: binding.engine,
      workspacePath: binding.workspacePath,
      worktreePath: binding.worktreePath,
      channel: msg.channel,
      channelThreadKey: binding.threadKey,
      existingSessionId: binding.activeSessionId,
      conversationId: binding.conversationId,
      attachContext: Boolean(binding.attachContextNext),
      replyTarget: target,
      sink,
      onBindingUpdated: (sessionId, conversationId) => {
        binding.activeSessionId = sessionId;
        if (conversationId) {
          binding.conversationId = conversationId;
        }
        binding.attachContextNext = false;
        this.options.store.setBinding(binding);
      },
    });
  }

  private async handleCommand(
    msg: IncomingChannelMessage,
    rawText: string,
    sink: ChannelReplySink,
  ): Promise<void> {
    const target = { chatId: msg.chatId, topicId: msg.topicId };
    const [rawCmd, ...argParts] = rawText.split(/\s+/);
    const cmd = rawCmd.split('@')[0].toLowerCase();
    const arg = argParts.join(' ').trim();

    if (cmd === '/start' || cmd === '/help') {
      const available = Array.from(this.adapters.keys()).join(' / ');
      await sink.sendText(
        target,
        [
          `AgentDeck (${available} + VS Code) 已就绪：`,
          '• /agent <antigravity|codex|claude> — 切换当前聊天使用的编码 Agent',
          '• /projects — 查看已连接的 VS Code 窗口与目录',
          '• /use <编号或名称> — 切换当前聊天绑定的工作区',
          '• /worktree <任务名> — 创建隔离 Git Worktree 并切换',
          '• /context — 下一条指令附带 VS Code 活动文件与报错',
          '• /new — 开启全新会话',
          '• /resume <id> — 恢复指定会话/thread_id',
          '• /diff — 查看当前工作区 Git Diff 摘要',
          '• /status — 查看当前引擎、运行中会话与待审批项',
          '• /stop — 中断当前正在执行的 Agent 任务',
        ].join('\n'),
      );
      return;
    }

    if (cmd === '/projects') {
      const list = Array.from(this.workspaces.values());
      if (list.length === 0) {
        await sink.sendText(target, '当前无在线 VS Code 工作区。');
        return;
      }
      const binding = this.resolveOrCreateBinding(msg);
      const lines = list.map((ws, idx) => {
        const active = binding?.workspacePath === ws.rootPath ? ' [当前]' : '';
        return `${idx + 1}. ${ws.name} (${ws.gitBranch ?? 'HEAD'})${active}\n   ${ws.rootPath}`;
      });
      await sink.sendText(target, `在线 VS Code 工作区：\n${lines.join('\n')}\n\n发送 /use <编号> 切换目标。`);
      return;
    }

    if (cmd === '/use') {
      const list = Array.from(this.workspaces.values());
      if (list.length === 0) {
        await sink.sendText(target, '暂无在线工作区可切换。');
        return;
      }
      const idx = Number.parseInt(arg, 10);
      const chosen =
        !Number.isNaN(idx) && idx >= 1 && idx <= list.length
          ? list[idx - 1]
          : list.find((w) => w.name.toLowerCase().includes(arg.toLowerCase()) || w.rootPath.includes(arg));

      if (!chosen) {
        await sink.sendText(target, `未找到匹配工作区 "${arg}"，请先发送 /projects 查看编号。`);
        return;
      }

      const threadKey = makeThreadKey(msg.channel, msg.chatId, msg.topicId);
      const prev = this.options.store.getBinding(threadKey);
      const binding: ChannelBinding = {
        threadKey,
        channel: msg.channel,
        chatId: msg.chatId,
        topicId: msg.topicId,
        workspacePath: chosen.rootPath,
        worktreePath: chosen.rootPath,
        engine: prev?.engine ?? this.options.defaultEngine ?? 'antigravity',
      };
      this.options.store.setBinding(binding);
      this.broadcast('binding.updated', { binding });
      await sink.sendText(target, `已切换当前对话目标至：${chosen.name}\n路径：${chosen.rootPath}`);
      return;
    }

    const binding = this.resolveOrCreateBinding(msg);
    if (!binding) {
      await sink.sendText(target, '请先打开 VS Code 工作区后再执行此命令。');
      return;
    }

    if (cmd === '/agent') {
      const normalized = arg.toLowerCase();
      const targetEngine: AgentEngineId | null =
        normalized === 'codex'
          ? 'codex'
          : normalized === 'antigravity' || normalized === 'agy'
            ? 'antigravity'
            : normalized === 'claude' || normalized === 'claude-code'
              ? 'claude-code'
              : null;

      if (!targetEngine) {
        const list = Array.from(this.adapters.values())
          .map((a) => `• ${a.id} (${a.displayName})${binding.engine === a.id ? ' [当前]' : ''}`)
          .join('\n');
        await sink.sendText(target, `可用编码 Agent：\n${list}\n\n发送 /agent antigravity、/agent codex 或 /agent claude 切换。`);
        return;
      }

      if (!this.adapters.has(targetEngine)) {
        await sink.sendText(target, `引擎 "${targetEngine}" 尚未注册，当前可用：${Array.from(this.adapters.keys()).join(', ')}`);
        return;
      }

      binding.engine = targetEngine;
      binding.activeSessionId = undefined;
      binding.conversationId = undefined;
      this.options.store.setBinding(binding);
      this.broadcast('binding.updated', { binding });
      const adapterInfo = this.adapters.get(targetEngine)!;
      await sink.sendText(
        target,
        `已切换当前对话 Agent 为：${adapterInfo.displayName} (${targetEngine})\n工作目录：${binding.worktreePath}`,
      );
      return;
    }

    if (cmd === '/worktree') {
      if (!arg) {
        await sink.sendText(target, '用法：/worktree <任务分支名>，例如 /worktree fix-auth');
        return;
      }
      try {
        const wt = await this.createWorktreeForRepo(binding.workspacePath, arg);
        binding.worktreePath = wt.path;
        binding.activeSessionId = undefined;
        binding.conversationId = undefined;
        this.options.store.setBinding(binding);
        this.broadcast('binding.updated', { binding });
        await sink.sendText(
          target,
          `已创建并切换到隔离 Worktree：\n分支：${wt.branch}\n目录：${wt.path}`,
        );
      } catch (err) {
        await sink.sendText(target, `创建 Worktree 失败：${(err as Error).message}`);
      }
      return;
    }

    if (cmd === '/new') {
      binding.activeSessionId = undefined;
      binding.conversationId = undefined;
      this.options.store.setBinding(binding);
      await sink.sendText(target, `已重置当前对话会话。下一条消息将在 ${binding.worktreePath} 开启全新 ${binding.engine} 会话。`);
      return;
    }

    if (cmd === '/resume') {
      if (!arg) {
        await sink.sendText(target, '用法：/resume <sessionOrThreadId>');
        return;
      }
      binding.conversationId = arg;
      this.options.store.setBinding(binding);
      await sink.sendText(target, `已绑定 ${binding.engine} 会话 ID：${arg}`);
      return;
    }

    if (cmd === '/context') {
      binding.attachContextNext = true;
      this.options.store.setBinding(binding);
      await sink.sendText(target, '已标记：你的下一条指令将自动附带 VS Code 当前打开的文件、选区和报错诊断。');
      return;
    }

    if (cmd === '/diff') {
      const { statText, files } = await this.getDiffForPath(binding.worktreePath);
      const summary =
        files.length > 0
          ? `${statText}\n\n共变更 ${files.length} 个文件，可在 VS Code 侧边栏点击一键 Diff 审查。`
          : statText;
      await sink.sendText(target, summary);
      return;
    }

    if (cmd === '/stop') {
      if (binding.activeSessionId && this.stopSession(binding.activeSessionId)) {
        await sink.sendText(target, `已向会话 ${binding.activeSessionId} 发送中断信号 (SIGINT)。`);
      } else {
        await sink.sendText(target, '当前没有正在运行的任务。');
      }
      return;
    }

    if (cmd === '/status') {
      const running = this.options.store.listSessions().filter((s) => s.status === 'running' || s.status === 'waiting_approval');
      const pending = this.pendingApprovals.size;
      await sink.sendText(
        target,
        [
          `当前目标路径：${binding.worktreePath}`,
          `引擎：${binding.engine}`,
          `当前会话：${binding.conversationId ?? '未开始'}`,
          `运行中任务：${running.length} | 待审批：${pending}`,
        ].join('\n'),
      );
      return;
    }

    await sink.sendText(target, `未知命令 ${cmd}，发送 /help 查看全部命令。`);
  }

  async runAgentPrompt(params: {
    prompt: string;
    engine: AgentEngineId;
    workspacePath: string;
    worktreePath: string;
    channel: ChannelId;
    channelThreadKey?: string;
    existingSessionId?: string;
    conversationId?: string;
    attachContext?: boolean;
    replyTarget?: { chatId: string; topicId?: string };
    sink?: ChannelReplySink;
    onBindingUpdated?: (sessionId: string, conversationId?: string) => void;
  }): Promise<AgentSession> {
    const adapter = this.adapters.get(params.engine);
    if (!adapter) {
      throw new Error(`Agent adapter "${params.engine}" is not registered.`);
    }

    const now = Date.now();
    let session = params.existingSessionId
      ? this.options.store.getSession(params.existingSessionId)
      : undefined;

    if (!session) {
      session = {
        id: this.nextId('sess'),
        engine: params.engine,
        conversationId: params.conversationId,
        workspacePath: params.workspacePath,
        worktreePath: params.worktreePath,
        branch: this.worktrees.get(params.worktreePath)?.branch,
        channel: params.channel,
        channelThreadKey: params.channelThreadKey,
        status: 'running',
        title: params.prompt.slice(0, 64),
        unread: false,
        createdAt: now,
        updatedAt: now,
        messages: [],
        modifiedFiles: [],
      };
    } else {
      session.status = 'running';
      session.updatedAt = now;
    }

    session.messages.push({
      id: this.nextId('msg'),
      role: 'user',
      text: params.prompt,
      timestamp: now,
    });
    this.options.store.upsertSession(session);
    this.broadcast('session.updated', { session });

    let contextPrefix: string | undefined;
    if (params.attachContext && this.options.events?.requestWorkspaceContext) {
      const ctx = await this.options.events.requestWorkspaceContext(params.workspacePath);
      if (ctx) {
        contextPrefix = formatWorkspaceContextPrefix(ctx);
      }
    }

    const controller = new AbortController();
    this.activeAbortControllers.set(session.id, controller);

    let streamMessageId: string | undefined;
    let assistantBuffer = '';
    const toolLog: string[] = [];

    const requestApproval = async (
      req: Omit<ApprovalRequest, 'id' | 'sessionId' | 'engine' | 'createdAt' | 'status'>,
    ): Promise<'approved' | 'denied'> => {
      const approval: ApprovalRequest = {
        id: this.nextId('appr'),
        sessionId: session!.id,
        engine: params.engine,
        toolName: req.toolName,
        commandOrTarget: req.commandOrTarget,
        reason: req.reason,
        riskLevel: req.riskLevel,
        createdAt: Date.now(),
        status: 'pending',
      };

      session!.status = 'waiting_approval';
      session!.updatedAt = Date.now();
      this.options.store.upsertSession(session!);
      this.broadcast('session.updated', { session });
      this.broadcast('approval.requested', { approval });

      if (params.sink?.sendApprovalPrompt && params.replyTarget) {
        await params.sink.sendApprovalPrompt(params.replyTarget, approval);
      }

      return new Promise<'approved' | 'denied'>((resolve) => {
        this.pendingApprovals.set(approval.id, {
          request: approval,
          target: params.replyTarget,
          resolve,
        });
      });
    };

    try {
      for await (const event of adapter.runTurn({
        sessionId: session.id,
        cwd: params.worktreePath,
        prompt: params.prompt,
        conversationId: session.conversationId,
        contextPrefix,
        signal: controller.signal,
        onApprovalRequest: requestApproval,
      })) {
        if (event.type === 'conversation_id') {
          session.conversationId = event.conversationId;
          params.onBindingUpdated?.(session.id, event.conversationId);
        } else if (event.type === 'text_delta') {
          assistantBuffer += event.text;
          this.broadcast('session.delta', { sessionId: session.id, text: event.text });
          if (params.sink?.updateStream && params.replyTarget) {
            const msgId = await params.sink.updateStream(
              { ...params.replyTarget, messageId: streamMessageId },
              assistantBuffer,
              false,
            );
            if (typeof msgId === 'string') {
              streamMessageId = msgId;
            }
          }
        } else if (event.type === 'tool_call') {
          const line = `[${event.toolName}] ${event.summary}`;
          toolLog.push(line);
          session.messages.push({
            id: this.nextId('msg'),
            role: 'tool',
            toolName: event.toolName,
            text: event.summary,
            timestamp: Date.now(),
          });
          this.broadcast('session.tool', { sessionId: session.id, toolName: event.toolName, summary: event.summary });
        } else if (event.type === 'file_modified') {
          if (!session.modifiedFiles.includes(event.filePath)) {
            session.modifiedFiles.push(event.filePath);
          }
          this.broadcast('session.file_modified', { sessionId: session.id, filePath: event.filePath });
        } else if (event.type === 'approval_needed') {
          const decision = await requestApproval({
            toolName: event.toolName,
            commandOrTarget: event.commandOrTarget,
            reason: event.reason,
            riskLevel: event.riskLevel,
          });
          if (decision === 'denied') {
            assistantBuffer += `\n\n[已拒绝操作：${event.commandOrTarget}]`;
          }
        } else if (event.type === 'done') {
          if (event.conversationId) {
            session.conversationId = event.conversationId;
          }
          if (event.finalText && !assistantBuffer) {
            assistantBuffer = event.finalText;
          }
        } else if (event.type === 'error') {
          session.status = controller.signal.aborted ? 'cancelled' : 'failed';
          assistantBuffer += `\n\n❌ ${event.message}`;
        }
      }

      if (session.status === 'running' || session.status === 'waiting_approval') {
        session.status = 'completed';
      }

      const finalOutput = assistantBuffer.trim() || (toolLog.length > 0 ? toolLog.join('\n') : '任务已完成。');
      session.messages.push({
        id: this.nextId('msg'),
        role: 'assistant',
        text: finalOutput,
        timestamp: Date.now(),
      });
      session.unread = params.channel !== 'vscode';
      session.updatedAt = Date.now();
      this.options.store.upsertSession(session);
      params.onBindingUpdated?.(session.id, session.conversationId);
      this.broadcast('session.updated', { session });

      if (params.sink && params.replyTarget) {
        if (params.sink.updateStream) {
          await params.sink.updateStream(
            { ...params.replyTarget, messageId: streamMessageId },
            finalOutput,
            true,
          );
        } else {
          await params.sink.sendText(params.replyTarget, finalOutput);
        }
      }

      return session;
    } finally {
      this.activeAbortControllers.delete(session.id);
    }
  }
}

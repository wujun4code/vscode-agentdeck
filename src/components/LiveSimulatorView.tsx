import { useEffect, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  GitBranch,
  GitFork,
  Send,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import type { DiffFileSummary } from '../../packages/protocol/src/index';
import { M1LiveSimulator } from '../utils/browserSimulator';

type RightTab = 'vscode' | 'diff' | 'wire';

const QUICK_PROMPTS = [
  { label: '/agent claude', text: '/agent claude' },
  { label: '/agent codex', text: '/agent codex' },
  { label: '/agent antigravity', text: '/agent antigravity' },
  { label: '/worktree fix-jwt', text: '/worktree fix-jwt' },
  { label: '/context', text: '/context' },
  { label: '修复报错并跑单测', text: '修复 authToken.ts 里的 TS18048 报错并补单元测试' },
  { label: '/diff', text: '/diff' },
];

export function LiveSimulatorView() {
  const simRef = useRef<M1LiveSimulator | null>(null);
  if (!simRef.current) {
    simRef.current = new M1LiveSimulator();
  }
  const sim = simRef.current;

  const [, setTick] = useState(0);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>('vscode');
  const [newWtName, setNewWtName] = useState('');
  const [wtError, setWtError] = useState('');
  const [activeDiffFiles, setActiveDiffFiles] = useState<DiffFileSummary[]>([]);
  const [selectedDiffPath, setSelectedDiffPath] = useState<string>('');
  const [wireFilter, setWireFilter] = useState<string>('all');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = sim.subscribe(() => setTick((n) => n + 1));
    void sim.init();
    return () => {
      unsub();
    };
  }, [sim]);

  const { snapshot, telegramMessages, wireLogs } = sim.getState();
  const pendingApprovals = snapshot.approvals.filter((a) => a.status === 'pending');
  const activeBinding = snapshot.bindings[0];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [telegramMessages.length]);

  const targetPath = activeBinding?.worktreePath || snapshot.workspaces[0]?.rootPath || '';
  const diffRevision = snapshot.sessions
    .map((s) => `${s.id}:${s.status}:${s.modifiedFiles.length}`)
    .join('|');

  useEffect(() => {
    if (!targetPath) return;
    let cancelled = false;
    void sim.getDiffs(targetPath).then((files) => {
      if (cancelled) return;
      setActiveDiffFiles(files);
      setSelectedDiffPath((prev) =>
        files.length > 0 && !files.some((f) => f.filePath === prev) ? files[0].filePath : prev,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [sim, targetPath, diffRevision]);

  const handleSendTelegram = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text) return;
    if (!textOverride) setInput('');
    setSending(true);
    try {
      await sim.sendFromTelegram(text);
    } finally {
      setSending(false);
    }
  };

  const handleCreateWorktree = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newWtName.trim();
    if (!cleaned) {
      setWtError('请输入任务分支名称，例如 feat-oauth');
      return;
    }
    setWtError('');
    const primaryRepo = snapshot.workspaces[0]?.rootPath;
    if (!primaryRepo) return;
    await sim.createWorktreeFromVsCode(primaryRepo, cleaned);
    setNewWtName('');
  };

  const filteredWireLogs =
    wireFilter === 'all' ? wireLogs : wireLogs.filter((item) => item.direction === wireFilter);

  const selectedDiff = activeDiffFiles.find((f) => f.filePath === selectedDiffPath) ?? activeDiffFiles[0];

  return (
    <div className="space-y-6">
      {/* Compact Top Summary Bar (Unboxed Tabular Metrics with Hairline Dividers) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-slate-500">在线 VS Code 窗口</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {snapshot.workspaces.length}
            </span>
            <span className="text-xs text-slate-500">协议 v{snapshot.protocolVersion}</span>
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-slate-500">Git Worktree 隔离数</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {snapshot.worktrees.length}
            </span>
            <span className="text-xs text-slate-500 truncate">
              当前: {activeBinding?.worktreePath.split('/').pop() ?? 'payments-api'}
            </span>
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-slate-500">Agent 会话</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {snapshot.sessions.length}
            </span>
            <span className="text-xs text-emerald-700 font-medium font-mono">
              {activeBinding?.engine === 'codex'
                ? 'codex exec --json'
                : activeBinding?.engine === 'claude-code'
                  ? 'claude stream-json'
                  : 'agy stream-json'}
            </span>
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-slate-500">待审批操作</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-xl font-semibold font-mono tabular-nums ${
                pendingApprovals.length > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {pendingApprovals.length}
            </span>
            <span className="text-xs text-slate-500">
              {pendingApprovals.length > 0 ? '手机 / VS Code 双向同步' : '无阻塞操作'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Split: Left Telegram Client <-> Right VS Code Extension & Diff / Wire */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Telegram Remote Controller */}
        <section
          aria-label="Telegram 远程控制端"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[580px] max-h-[680px]"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Telegram Bot 远程终端</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Long Polling · 白名单 ID <span className="font-mono tabular-nums">19842201</span>
              </p>
            </div>
            <span className="text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
              {snapshot.telegramConnected ? '已连接' : '未连接'}
            </span>
          </div>

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-slate-50/60">
            {telegramMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.sender === 'user'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {msg.text}

                  {msg.approval && (
                    <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
                      <div className="text-xs text-slate-500">
                        风险等级: <span className="font-mono font-medium text-amber-700">{msg.approval.riskLevel.toUpperCase()}</span>
                        {' · '}
                        原因: {msg.approval.reason}
                      </div>
                      {msg.approval.status === 'pending' ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => sim.resolveApproval(msg.approval!.id, 'approved', 'telegram')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            允许执行
                          </button>
                          <button
                            type="button"
                            onClick={() => sim.resolveApproval(msg.approval!.id, 'denied', 'telegram')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            拒绝
                          </button>
                        </div>
                      ) : (
                        <div className="text-xs font-medium text-slate-600">
                          {msg.approval.status === 'approved' ? '已允许' : '已拒绝'} · 由{' '}
                          {msg.approval.resolvedBy === 'vscode' ? 'VS Code 端' : 'Telegram 端'} 确认
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <span className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
                  {new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
                </span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Command Strip */}
          <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center gap-1.5">
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={sending}
                onClick={() => void handleSendTelegram(item.text)}
                className="px-2.5 py-1 text-xs font-mono text-slate-600 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendTelegram();
            }}
            className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2 rounded-b-lg"
          >
            <label htmlFor="tg-command-input" className="sr-only">
              发送 Telegram 指令
            </label>
            <input
              id="tg-command-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入自然语言指令或 /worktree、/diff..."
              className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="发送指令"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              发送
            </button>
          </form>
        </section>

        {/* Right Column: VS Code Extension Sidebar, Native Diff Review & RPC Wire Log */}
        <section
          aria-label="VS Code 插件与守护进程状态面板"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[580px] max-h-[680px]"
        >
          {/* Segmented View Switcher */}
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'vscode'}
                onClick={() => setRightTab('vscode')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  rightTab === 'vscode'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                VS Code 侧边栏
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'diff'}
                onClick={() => setRightTab('diff')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  rightTab === 'diff'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Diff 审查 ({activeDiffFiles.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'wire'}
                onClick={() => setRightTab('wire')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  rightTab === 'wire'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                JSON-RPC 通信流 ({wireLogs.length})
              </button>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              ~/.agentdeck/daemon.sock
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {rightTab === 'vscode' && (
              <div className="space-y-6">
                {/* Pending Approvals synced from Daemon */}
                {pendingApprovals.length > 0 && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                      <ShieldAlert className="w-4 h-4 text-amber-700" aria-hidden="true" />
                      <span>待审批操作（与 Telegram 端双向实时同步）</span>
                    </div>
                    {pendingApprovals.map((appr) => (
                      <div
                        key={appr.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-amber-200/70"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-mono font-medium text-slate-900 truncate">
                            {appr.toolName}: {appr.commandOrTarget}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">{appr.reason}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => sim.resolveApproval(appr.id, 'approved', 'vscode')}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md whitespace-nowrap cursor-pointer"
                          >
                            在 VS Code 允许
                          </button>
                          <button
                            type="button"
                            onClick={() => sim.resolveApproval(appr.id, 'denied', 'vscode')}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                          >
                            拒绝
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Workspaces & Worktrees Tree */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <h3 className="text-xs font-semibold text-slate-700">
                      Workspaces &amp; Git Worktrees
                    </h3>
                    <form onSubmit={handleCreateWorktree} className="flex items-center gap-2">
                      <label htmlFor="new-worktree-input" className="sr-only">
                        新建 Worktree 分支名
                      </label>
                      <input
                        id="new-worktree-input"
                        type="text"
                        value={newWtName}
                        onChange={(e) => {
                          setNewWtName(e.target.value);
                          if (wtError) setWtError('');
                        }}
                        placeholder="新任务分支如 feat-oauth"
                        className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-slate-50 focus:outline-none focus:ring-1 focus:ring-sky-500 w-44"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <GitFork className="w-3.5 h-3.5" aria-hidden="true" />
                        新建 Worktree
                      </button>
                    </form>
                  </div>
                  {wtError && <p className="text-xs text-rose-600 mt-1.5">{wtError}</p>}

                  <div className="mt-3 divide-y divide-slate-100">
                    {snapshot.workspaces.map((ws) => {
                      const repoWts = snapshot.worktrees.filter((w) => w.repoRoot === ws.rootPath);
                      return (
                        <div key={ws.windowId} className="py-2.5">
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-medium text-slate-900">{ws.name}</span>
                            <span className="text-xs text-slate-500 font-mono">
                              {ws.rootPath} · {ws.windowId}
                            </span>
                          </div>
                          <div className="mt-2 pl-4 space-y-1.5">
                            {repoWts.map((wt) => {
                              const isActiveTarget = activeBinding?.worktreePath === wt.path;
                              return (
                                <div
                                  key={wt.id}
                                  className="flex items-center justify-between text-xs py-1"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <GitBranch
                                      className="w-3.5 h-3.5 text-slate-400 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span className="font-mono text-slate-800 truncate">
                                      {wt.branch}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-slate-500 truncate">
                                      {wt.isMain ? '主工作树' : wt.path}
                                    </span>
                                  </div>
                                  {isActiveTarget && (
                                    <span className="text-sky-700 font-medium whitespace-nowrap shrink-0">
                                      Telegram 绑定目标
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Agent Sessions List */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 pb-2 border-b border-slate-200">
                    Agent Sessions
                  </h3>
                  {snapshot.sessions.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">
                      暂无活跃会话。请在左侧 Telegram 端点击快捷指令或发送任意任务。
                    </div>
                  ) : (
                    <div className="mt-2 divide-y divide-slate-100">
                      {snapshot.sessions.map((session) => (
                        <div key={session.id} className="py-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900 truncate">
                              {session.title}
                            </span>
                            <span
                              className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                                session.status === 'completed'
                                  ? 'text-emerald-700'
                                  : session.status === 'waiting_approval'
                                    ? 'text-amber-700'
                                    : session.status === 'failed'
                                      ? 'text-rose-700'
                                      : 'text-sky-700'
                              }`}
                            >
                              {session.engine} · {session.status}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono">
                            {session.worktreePath} · conv: {session.conversationId ?? 'pending'}
                          </div>
                          {session.modifiedFiles.length > 0 && (
                            <div className="pt-1 flex flex-wrap items-center gap-3">
                              {session.modifiedFiles.map((fp) => (
                                <button
                                  key={fp}
                                  type="button"
                                  onClick={() => {
                                    setSelectedDiffPath(fp);
                                    setRightTab('diff');
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-mono text-sky-700 hover:text-sky-900 hover:underline cursor-pointer"
                                >
                                  <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  {fp} (审查 Diff)
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {rightTab === 'diff' && (
              <div className="space-y-4">
                {activeDiffFiles.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500">
                    当前 Worktree 暂无代码变更。发送一条修复指令并允许执行后，这里会实时展示原生 Diff 预览。
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200">
                      {activeDiffFiles.map((file) => (
                        <button
                          key={file.filePath}
                          type="button"
                          onClick={() => setSelectedDiffPath(file.filePath)}
                          className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            selectedDiff?.filePath === file.filePath
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {file.filePath} (+{file.additions} / -{file.deletions})
                        </button>
                      ))}
                    </div>
                    {selectedDiff && (
                      <div className="border border-slate-200 rounded-lg overflow-hidden">
                        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 font-mono">
                          <span>HEAD ↔ Worktree: {selectedDiff.filePath}</span>
                          <span className="tabular-nums">
                            <span className="text-emerald-700">+{selectedDiff.additions}</span>{' '}
                            <span className="text-rose-700">-{selectedDiff.deletions}</span>
                          </span>
                        </div>
                        <pre className="p-4 text-xs font-mono leading-6 overflow-x-auto bg-white">
                          {(selectedDiff.hunkPreview ?? '').split('\n').map((line, idx) => {
                            const cls = line.startsWith('+')
                              ? 'bg-emerald-50 text-emerald-900'
                              : line.startsWith('-')
                                ? 'bg-rose-50 text-rose-900'
                                : line.startsWith('@@')
                                  ? 'text-sky-700 font-medium'
                                  : 'text-slate-700';
                            return (
                              <div key={idx} className={`px-2 -mx-2 ${cls}`}>
                                {line}
                              </div>
                            );
                          })}
                        </pre>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {rightTab === 'wire' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-200">
                  {[
                    'all',
                    'TG → Daemon',
                    'Daemon → agy',
                    'agy → Daemon',
                    'Daemon → codex',
                    'codex → Daemon',
                    'Daemon → claude',
                    'claude → Daemon',
                    'Daemon → VS Code',
                    'VS Code → Daemon',
                  ].map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => setWireFilter(dir)}
                        className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          wireFilter === dir
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {dir === 'all' ? '全部帧' : dir}
                      </button>
                    ),
                  )}
                </div>
                <div className="divide-y divide-slate-100">
                  {filteredWireLogs.map((log) => (
                    <div key={log.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span className="font-mono font-semibold text-sky-700 whitespace-nowrap">
                            {log.direction}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-800 truncate">{log.summary}</span>
                        </div>
                        <span className="font-mono text-slate-400 tabular-nums shrink-0">
                          {new Date(log.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
                        </span>
                      </div>
                      <pre className="text-[11px] font-mono text-slate-600 bg-slate-50 px-3 py-2 rounded overflow-x-auto">
                        {log.payload}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

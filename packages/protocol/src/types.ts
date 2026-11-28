export const PROTOCOL_VERSION = '1.0.0';

export type AgentEngineId = 'antigravity' | 'claude-code' | 'codex';
export type ChannelId = 'telegram' | 'wecom' | 'teams' | 'vscode';

export interface DiagnosticItem {
  file: string;
  line: number;
  column: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
  source?: string;
}

export interface WorkspaceContextSnapshot {
  windowId: string;
  rootPath: string;
  activeFile?: string;
  selectionText?: string;
  selectionRange?: { startLine: number; endLine: number };
  diagnostics: DiagnosticItem[];
  capturedAt: number;
}

export interface WorkspaceRegistration {
  windowId: string;
  name: string;
  rootPath: string;
  gitBranch?: string;
  connectedAt: number;
  lastHeartbeatAt: number;
}

export interface WorktreeInfo {
  id: string;
  repoRoot: string;
  path: string;
  branch: string;
  isMain: boolean;
  createdAt: number;
  dirtyFilesCount?: number;
}

export type SessionStatus = 'idle' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'cancelled';

export interface SessionMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  text: string;
  toolName?: string;
  timestamp: number;
}

export interface AgentSession {
  id: string;
  engine: AgentEngineId;
  conversationId?: string;
  workspacePath: string;
  worktreePath: string;
  branch?: string;
  channel: ChannelId;
  channelThreadKey?: string; // e.g., telegram:<chatId>:<topicId>
  status: SessionStatus;
  title: string;
  unread: boolean;
  createdAt: number;
  updatedAt: number;
  messages: SessionMessage[];
  modifiedFiles: string[];
}

export interface ApprovalRequest {
  id: string;
  sessionId: string;
  engine: AgentEngineId;
  toolName: string;
  commandOrTarget: string;
  reason: string;
  riskLevel: 'low' | 'medium' | 'high';
  createdAt: number;
  status: 'pending' | 'approved' | 'denied' | 'expired';
  resolvedBy?: ChannelId;
  resolvedAt?: number;
}

export interface ApprovalDecision {
  approvalId: string;
  decision: 'approved' | 'denied';
  resolvedBy: ChannelId;
}

export type AgentEvent =
  | { type: 'conversation_id'; conversationId: string }
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; toolName: string; summary: string; filePath?: string }
  | {
      type: 'approval_needed';
      toolName: string;
      commandOrTarget: string;
      reason: string;
      riskLevel: 'low' | 'medium' | 'high';
    }
  | { type: 'file_modified'; filePath: string }
  | { type: 'done'; finalText?: string; conversationId?: string }
  | { type: 'error'; message: string };

export interface RunTurnInput {
  sessionId: string;
  cwd: string;
  prompt: string;
  conversationId?: string;
  continueLatest?: boolean;
  contextPrefix?: string;
  signal: AbortSignal;
  onApprovalRequest?: (
    req: Omit<ApprovalRequest, 'id' | 'sessionId' | 'engine' | 'createdAt' | 'status'>,
  ) => Promise<'approved' | 'denied'>;
}

export interface AgentAdapter {
  readonly id: AgentEngineId;
  readonly displayName: string;
  isAvailable(): Promise<boolean>;
  runTurn(input: RunTurnInput): AsyncIterable<AgentEvent>;
}

export interface IncomingChannelMessage {
  channel: ChannelId;
  userId: string;
  username?: string;
  chatId: string;
  topicId?: string;
  text: string;
  timestamp: number;
}

export interface ChannelBinding {
  threadKey: string;
  channel: ChannelId;
  chatId: string;
  topicId?: string;
  workspacePath: string;
  worktreePath: string;
  engine: AgentEngineId;
  activeSessionId?: string;
  conversationId?: string;
  attachContextNext?: boolean;
}

export interface DiffFileSummary {
  filePath: string;
  additions: number;
  deletions: number;
  status: 'modified' | 'added' | 'deleted';
  hunkPreview?: string;
}

export interface DaemonStateSnapshot {
  protocolVersion: string;
  daemonPid: number;
  startedAt: number;
  workspaces: WorkspaceRegistration[];
  worktrees: WorktreeInfo[];
  sessions: AgentSession[];
  approvals: ApprovalRequest[];
  bindings: ChannelBinding[];
  telegramConnected: boolean;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse;

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { AgentEngineId } from '../../protocol/src/index';
import type { ClaudePermissionMode } from './adapters/claudeCodeParser';

export interface DaemonConfig {
  dataDir: string;
  socketPath: string;
  stateFile: string;
  worktreeBaseDir: string;
  defaultEngine: AgentEngineId;
  telegram: {
    enabled: boolean;
    botToken: string;
    allowedUserIds: string[];
    pollTimeoutSec: number;
    editThrottleMs: number;
  };
  antigravity: {
    binaryPath: string;
    extraArgs: string[];
    requireApprovalForShell: boolean;
  };
  codex: {
    binaryPath: string;
    model?: string;
    sandboxMode: 'read-only' | 'workspace-write' | 'danger-full-access';
    extraArgs: string[];
  };
  claudeCode: {
    binaryPath: string;
    model?: string;
    permissionMode: ClaudePermissionMode;
    extraArgs: string[];
  };
}

export function getDefaultDataDir(): string {
  return process.env.AGENTDECK_DATA_DIR || path.join(os.homedir(), '.agentdeck');
}

export function getDefaultSocketPath(dataDir = getDefaultDataDir()): string {
  if (process.env.AGENTDECK_SOCKET_PATH) {
    return process.env.AGENTDECK_SOCKET_PATH;
  }
  if (process.platform === 'win32') {
    return '\\\\.\\pipe\\agentdeck-daemon';
  }
  return path.join(dataDir, 'daemon.sock');
}

function normalizeDefaultEngine(raw?: string): AgentEngineId {
  if (raw === 'codex') return 'codex';
  if (raw === 'claude-code' || raw === 'claude') return 'claude-code';
  return 'antigravity';
}

export function loadDaemonConfig(): DaemonConfig {
  const dataDir = getDefaultDataDir();
  const configFile = path.join(dataDir, 'config.json');

  let fileConfig: Partial<{
    worktreeBaseDir: string;
    defaultEngine: AgentEngineId;
    telegram: Partial<DaemonConfig['telegram']>;
    antigravity: Partial<DaemonConfig['antigravity']>;
    codex: Partial<DaemonConfig['codex']>;
    claudeCode: Partial<DaemonConfig['claudeCode']>;
  }> = {};

  if (fs.existsSync(configFile)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    } catch {
      fileConfig = {};
    }
  }

  const envAllowed = process.env.TELEGRAM_ALLOWED_USER_IDS
    ? process.env.TELEGRAM_ALLOWED_USER_IDS.split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    : undefined;

  const botToken = process.env.TELEGRAM_BOT_TOKEN ?? fileConfig.telegram?.botToken ?? '';
  const allowedUserIds = envAllowed ?? fileConfig.telegram?.allowedUserIds ?? [];
  const defaultEngine = normalizeDefaultEngine(
    process.env.AGENTDECK_DEFAULT_ENGINE ?? fileConfig.defaultEngine,
  );

  return {
    dataDir,
    socketPath: getDefaultSocketPath(dataDir),
    stateFile: path.join(dataDir, 'state.json'),
    worktreeBaseDir:
      process.env.AGENTDECK_WORKTREE_BASE_DIR ??
      fileConfig.worktreeBaseDir ??
      path.join(dataDir, 'worktrees'),
    defaultEngine,
    telegram: {
      enabled: Boolean(botToken),
      botToken,
      allowedUserIds: allowedUserIds.map(String),
      pollTimeoutSec: fileConfig.telegram?.pollTimeoutSec ?? 25,
      editThrottleMs: fileConfig.telegram?.editThrottleMs ?? 1400,
    },
    antigravity: {
      binaryPath: process.env.AGY_BIN ?? fileConfig.antigravity?.binaryPath ?? 'agy',
      extraArgs: fileConfig.antigravity?.extraArgs ?? [],
      requireApprovalForShell: fileConfig.antigravity?.requireApprovalForShell ?? true,
    },
    codex: {
      binaryPath: process.env.CODEX_BIN ?? fileConfig.codex?.binaryPath ?? 'codex',
      model: process.env.CODEX_MODEL ?? fileConfig.codex?.model,
      sandboxMode: fileConfig.codex?.sandboxMode ?? 'workspace-write',
      extraArgs: fileConfig.codex?.extraArgs ?? [],
    },
    claudeCode: {
      binaryPath: process.env.CLAUDE_BIN ?? fileConfig.claudeCode?.binaryPath ?? 'claude',
      model: process.env.CLAUDE_MODEL ?? fileConfig.claudeCode?.model,
      permissionMode: fileConfig.claudeCode?.permissionMode ?? 'acceptEdits',
      extraArgs: fileConfig.claudeCode?.extraArgs ?? [],
    },
  };
}

export function writeDefaultConfig(
  overrides: {
    botToken: string;
    allowedUserIds: string[];
    defaultEngine?: AgentEngineId;
    binaryPath?: string;
    codexBinaryPath?: string;
    claudeCodeBinaryPath?: string;
    worktreeBaseDir?: string;
  },
  dataDir = getDefaultDataDir(),
): string {
  fs.mkdirSync(dataDir, { recursive: true });
  const configPath = path.join(dataDir, 'config.json');
  const payload = {
    worktreeBaseDir: overrides.worktreeBaseDir || path.join(dataDir, 'worktrees'),
    defaultEngine: overrides.defaultEngine || 'antigravity',
    telegram: {
      botToken: overrides.botToken,
      allowedUserIds: overrides.allowedUserIds,
      pollTimeoutSec: 25,
      editThrottleMs: 1400,
    },
    antigravity: {
      binaryPath: overrides.binaryPath || 'agy',
      extraArgs: [],
      requireApprovalForShell: true,
    },
    codex: {
      binaryPath: overrides.codexBinaryPath || 'codex',
      sandboxMode: 'workspace-write',
      extraArgs: [],
    },
    claudeCode: {
      binaryPath: overrides.claudeCodeBinaryPath || 'claude',
      permissionMode: 'acceptEdits',
      extraArgs: [],
    },
  };
  fs.writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  return configPath;
}

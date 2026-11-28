export interface M1SetupFormValues {
  botToken: string;
  allowedUserIdsRaw: string;
  defaultEngine: 'antigravity' | 'codex' | 'claude-code';
  agyBinaryPath: string;
  codexBinaryPath: string;
  codexSandboxMode: 'read-only' | 'workspace-write' | 'danger-full-access';
  claudeCodeBinaryPath: string;
  claudePermissionMode: 'default' | 'acceptEdits' | 'plan' | 'dontAsk';
  worktreeBaseDir: string;
  editThrottleMs: number;
  requireApprovalForShell: boolean;
}

export interface M1SetupValidationErrors {
  botToken?: string;
  allowedUserIdsRaw?: string;
  agyBinaryPath?: string;
  codexBinaryPath?: string;
  claudeCodeBinaryPath?: string;
  worktreeBaseDir?: string;
}

export interface GeneratedM1Config {
  daemonConfigJson: string;
  vscodeSettingsJson: string;
  bootstrapCommand: string;
}

export function validateM1Setup(values: M1SetupFormValues): M1SetupValidationErrors {
  const errors: M1SetupValidationErrors = {};
  const token = values.botToken.trim();
  if (!token) {
    errors.botToken = '请填写 @BotFather 生成的 Telegram Bot Token';
  } else if (!/^\d{6,15}:[A-Za-z0-9_-]{20,}$/.test(token)) {
    errors.botToken = 'Token 格式应为 <数字ID>:<密钥>，例如 7123456789:AAH...';
  }

  const ids = values.allowedUserIdsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    errors.allowedUserIdsRaw = '请至少填写一个允许遥控的 Telegram 数字 User ID';
  } else if (ids.some((id) => !/^\d{5,15}$/.test(id))) {
    errors.allowedUserIdsRaw = 'User ID 必须是纯数字（多个 ID 用英文逗号分隔）';
  }

  if (!values.agyBinaryPath.trim()) {
    errors.agyBinaryPath = '请填写 Antigravity CLI 可执行路径（默认为 agy）';
  }

  if (!values.codexBinaryPath.trim()) {
    errors.codexBinaryPath = '请填写 OpenAI Codex CLI 可执行路径（默认为 codex）';
  }

  if (!values.claudeCodeBinaryPath.trim()) {
    errors.claudeCodeBinaryPath = '请填写 Claude Code CLI 可执行路径（默认为 claude）';
  }

  if (!values.worktreeBaseDir.trim()) {
    errors.worktreeBaseDir = '请填写 Git Worktree 隔离目录路径';
  }

  return errors;
}

export function generateM1ConfigArtifacts(values: M1SetupFormValues): GeneratedM1Config {
  const allowedUserIds = values.allowedUserIdsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const daemonConfig = {
    worktreeBaseDir: values.worktreeBaseDir.trim(),
    defaultEngine: values.defaultEngine,
    telegram: {
      botToken: values.botToken.trim(),
      allowedUserIds,
      pollTimeoutSec: 25,
      editThrottleMs: values.editThrottleMs,
    },
    antigravity: {
      binaryPath: values.agyBinaryPath.trim(),
      extraArgs: [],
      requireApprovalForShell: values.requireApprovalForShell,
    },
    codex: {
      binaryPath: values.codexBinaryPath.trim(),
      sandboxMode: values.codexSandboxMode,
      extraArgs: [],
    },
    claudeCode: {
      binaryPath: values.claudeCodeBinaryPath.trim(),
      permissionMode: values.claudePermissionMode,
      extraArgs: [],
    },
  };

  const vscodeSettings = {
    'agentDeck.autoStartDaemon': true,
    'agentDeck.daemonEntryPath': '',
    'agentDeck.socketPath': '',
  };

  const bootstrapCommand = [
    'bash scripts/setup-m1.sh',
    `node packages/daemon/dist/index.mjs init "${values.botToken.trim()}" "${allowedUserIds.join(',')}"`,
    'code --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix',
  ].join(' && \\\n  ');

  return {
    daemonConfigJson: JSON.stringify(daemonConfig, null, 2),
    vscodeSettingsJson: JSON.stringify(vscodeSettings, null, 2),
    bootstrapCommand,
  };
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { ApprovalRequest, DaemonStateSnapshot, WorktreeInfo } from '../../protocol/src/index';
import { DaemonManager } from './daemonManager';
import { GIT_HEAD_SCHEME, GitHeadContentProvider, openNativeDiffReview } from './diffReview';
import {
  ApprovalsTreeProvider,
  DeckTreeItem,
  SessionsTreeProvider,
  WorkspacesTreeProvider,
} from './views/deckTreeProviders';
import { WorkspaceBridge } from './workspaceBridge';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const daemonManager = new DaemonManager(context.extensionPath);
  const workspaceBridge = new WorkspaceBridge();

  const workspacesView = new WorkspacesTreeProvider();
  const sessionsView = new SessionsTreeProvider();
  const approvalsView = new ApprovalsTreeProvider();

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = 'agentdeck.startDaemon';
  statusBar.text = '$(radio-tower) AgentDeck: Connecting...';
  statusBar.show();

  context.subscriptions.push(
    statusBar,
    vscode.workspace.registerTextDocumentContentProvider(GIT_HEAD_SCHEME, new GitHeadContentProvider()),
    vscode.window.registerTreeDataProvider('agentdeck.workspaces', workspacesView),
    vscode.window.registerTreeDataProvider('agentdeck.sessions', sessionsView),
    vscode.window.registerTreeDataProvider('agentdeck.approvals', approvalsView),
  );

  let heartbeatTimer: NodeJS.Timeout | undefined;

  const refreshAll = async (): Promise<void> => {
    if (!daemonManager.client.isConnected) {
      workspacesView.update(null);
      sessionsView.update(null);
      approvalsView.update(null);
      statusBar.text = '$(circle-slash) AgentDeck: Offline';
      return;
    }

    try {
      const snapshot = await daemonManager.client.call<DaemonStateSnapshot>('state.get');
      workspacesView.update(snapshot);
      sessionsView.update(snapshot);
      approvalsView.update(snapshot);

      const pendingCount = snapshot.approvals.filter((a) => a.status === 'pending').length;
      const tgLabel = snapshot.telegramConnected ? 'TG Online' : 'TG Unconfigured';
      statusBar.text =
        pendingCount > 0
          ? `$(shield) AgentDeck: ${pendingCount} Approval${pendingCount > 1 ? 's' : ''} (${tgLabel})`
          : `$(radio-tower) AgentDeck: ${tgLabel}`;
    } catch {
      statusBar.text = '$(warning) AgentDeck: Reconnecting';
    }
  };

  daemonManager.client.setServerRequestHandler(async (method) => {
    if (method === 'workspace.getContext') {
      return workspaceBridge.captureContextSnapshot();
    }
    return null;
  });

  daemonManager.client.on('notification', (method: string, params: Record<string, unknown>) => {
    void refreshAll();
    if (method === 'approval.requested' && params.approval) {
      const approval = params.approval as ApprovalRequest;
      void vscode.window
        .showWarningMessage(
          `AgentDeck 权限审批 [${approval.riskLevel.toUpperCase()}]: ${approval.toolName} → ${approval.commandOrTarget}`,
          '允许执行',
          '拒绝',
        )
        .then(async (choice) => {
          if (!choice) return;
          await daemonManager.client.call('approval.resolve', {
            approvalId: approval.id,
            decision: choice === '允许执行' ? 'approved' : 'denied',
          });
          await refreshAll();
        });
    }
  });

  daemonManager.client.on('disconnected', () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    void refreshAll();
  });

  const connectAndRegister = async (): Promise<void> => {
    try {
      await daemonManager.ensureConnected();
      const rootPath = workspaceBridge.getPrimaryRootPath();
      if (rootPath) {
        const gitBranch = await workspaceBridge.detectGitBranch(rootPath);
        await daemonManager.client.call('workspace.register', {
          windowId: workspaceBridge.windowId,
          name: workspaceBridge.getWorkspaceName(),
          rootPath,
          gitBranch,
        });
      }
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => {
        if (daemonManager.client.isConnected) {
          void daemonManager.client.call('workspace.heartbeat').catch(() => undefined);
        }
      }, 15000);
      await refreshAll();
    } catch (err) {
      statusBar.text = '$(error) AgentDeck: Daemon Error';
      void vscode.window.showErrorMessage(`AgentDeck: ${(err as Error).message}`);
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('agentdeck.refresh', () => void refreshAll()),
    vscode.commands.registerCommand('agentdeck.startDaemon', () => void connectAndRegister()),
    vscode.commands.registerCommand('agentdeck.stopDaemon', async () => {
      await daemonManager.stopDaemon();
      void vscode.window.showInformationMessage('AgentDeck background daemon stopped.');
      await refreshAll();
    }),
    vscode.commands.registerCommand('agentdeck.configureTelegram', async () => {
      const botToken = await vscode.window.showInputBox({
        prompt: 'Enter Telegram Bot Token (from @BotFather)',
        password: true,
        ignoreFocusOut: true,
      });
      if (!botToken) return;

      const userIdsRaw = await vscode.window.showInputBox({
        prompt: 'Enter allowed Telegram User IDs (comma-separated, e.g. 123456789)',
        ignoreFocusOut: true,
      });
      if (!userIdsRaw) return;

      const dataDir = path.join(os.homedir(), '.agentdeck');
      fs.mkdirSync(dataDir, { recursive: true });
      const configPath = path.join(dataDir, 'config.json');
      const config = {
        worktreeBaseDir: path.join(dataDir, 'worktrees'),
        defaultEngine: 'antigravity',
        telegram: {
          botToken: botToken.trim(),
          allowedUserIds: userIdsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          pollTimeoutSec: 25,
          editThrottleMs: 1400,
        },
        antigravity: {
          binaryPath: 'agy',
          extraArgs: [],
          requireApprovalForShell: true,
        },
        codex: {
          binaryPath: 'codex',
          sandboxMode: 'workspace-write',
          extraArgs: [],
        },
        claudeCode: {
          binaryPath: 'claude',
          permissionMode: 'acceptEdits',
          extraArgs: [],
        },
      };
      fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
      await daemonManager.stopDaemon().catch(() => undefined);
      await connectAndRegister();
      void vscode.window.showInformationMessage(`Saved Telegram config to ${configPath} and restarted Daemon.`);
    }),
    vscode.commands.registerCommand('agentdeck.createWorktree', async () => {
      const rootPath = workspaceBridge.getPrimaryRootPath();
      if (!rootPath) {
        void vscode.window.showWarningMessage('Open a git repository folder first.');
        return;
      }
      const taskName = await vscode.window.showInputBox({
        prompt: 'New isolated Git Worktree task name (branch will be agent/<name>)',
        placeHolder: 'feat-oauth-fix',
      });
      if (!taskName) return;
      await daemonManager.client.call('worktree.create', { repoRoot: rootPath, taskName });
      await refreshAll();
    }),
    vscode.commands.registerCommand('agentdeck.openWorktreeWindow', (item?: DeckTreeItem) => {
      const wt = item?.payload as WorktreeInfo | undefined;
      if (!wt) return;
      void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(wt.path), true);
    }),
    vscode.commands.registerCommand('agentdeck.sendPrompt', async () => {
      const rootPath = workspaceBridge.getPrimaryRootPath();
      if (!rootPath) return;
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'Antigravity CLI (agy)', engine: 'antigravity' as const },
          { label: 'OpenAI Codex CLI (codex)', engine: 'codex' as const },
          { label: 'Claude Code CLI (claude)', engine: 'claude-code' as const },
        ],
        { placeHolder: 'Select coding agent engine' },
      );
      if (!picked) return;
      const prompt = await vscode.window.showInputBox({
        prompt: `Send instruction to ${picked.label} with current VS Code context`,
        placeHolder: 'Fix the TypeScript diagnostics in active file and run tests',
      });
      if (!prompt) return;
      await daemonManager.client.call('session.sendPrompt', {
        prompt,
        engine: picked.engine,
        workspacePath: rootPath,
        worktreePath: rootPath,
        attachContext: true,
      });
      await refreshAll();
    }),
    vscode.commands.registerCommand('agentdeck.approveAction', async (item?: DeckTreeItem) => {
      const approval = item?.payload as ApprovalRequest | undefined;
      if (!approval) return;
      await daemonManager.client.call('approval.resolve', {
        approvalId: approval.id,
        decision: 'approved',
      });
      await refreshAll();
    }),
    vscode.commands.registerCommand('agentdeck.denyAction', async (item?: DeckTreeItem) => {
      const approval = item?.payload as ApprovalRequest | undefined;
      if (!approval) return;
      await daemonManager.client.call('approval.resolve', {
        approvalId: approval.id,
        decision: 'denied',
      });
      await refreshAll();
    }),
    vscode.commands.registerCommand('agentdeck.reviewDiff', async (item?: DeckTreeItem) => {
      const info = item?.payload as { worktreePath: string; filePath: string; sessionId: string } | undefined;
      if (!info) return;
      await daemonManager.client.call('session.markRead', { sessionId: info.sessionId }).catch(() => undefined);
      await openNativeDiffReview(info.worktreePath, info.filePath);
    }),
    {
      dispose: () => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        daemonManager.client.disconnect();
      },
    },
  );

  void connectAndRegister();
}

export function deactivate(): void {
  // Intentionally keep the detached background Daemon alive so Telegram sessions survive window close.
}

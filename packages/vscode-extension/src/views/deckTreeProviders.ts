import path from 'node:path';
import * as vscode from 'vscode';
import type {
  AgentSession,
  ApprovalRequest,
  DaemonStateSnapshot,
  WorkspaceRegistration,
  WorktreeInfo,
} from '../../../protocol/src/index';

export class DeckTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly kind: 'workspace' | 'worktree' | 'session' | 'modifiedFile' | 'approval' | 'info',
    public readonly payload?: unknown,
  ) {
    super(label, collapsibleState);
    this.contextValue = kind;
  }
}

export class WorkspacesTreeProvider implements vscode.TreeDataProvider<DeckTreeItem> {
  private readonly emitter = new vscode.EventEmitter<DeckTreeItem | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private snapshot: DaemonStateSnapshot | null = null;

  update(snapshot: DaemonStateSnapshot | null): void {
    this.snapshot = snapshot;
    this.emitter.fire(undefined);
  }

  getTreeItem(element: DeckTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: DeckTreeItem): DeckTreeItem[] {
    if (!this.snapshot) {
      return [
        new DeckTreeItem('Daemon offline — click Start Daemon', vscode.TreeItemCollapsibleState.None, 'info'),
      ];
    }

    if (!element) {
      if (this.snapshot.workspaces.length === 0) {
        return [
          new DeckTreeItem('No open workspace folders', vscode.TreeItemCollapsibleState.None, 'info'),
        ];
      }
      return this.snapshot.workspaces.map((ws: WorkspaceRegistration) => {
        const item = new DeckTreeItem(
          ws.name,
          vscode.TreeItemCollapsibleState.Expanded,
          'workspace',
          ws,
        );
        item.description = ws.gitBranch ?? 'HEAD';
        item.tooltip = ws.rootPath;
        item.iconPath = new vscode.ThemeIcon('folder-active');
        return item;
      });
    }

    if (element.kind === 'workspace') {
      const ws = element.payload as WorkspaceRegistration;
      const wts = this.snapshot.worktrees.filter((w: WorktreeInfo) => w.repoRoot === ws.rootPath);
      return wts.map((wt: WorktreeInfo) => {
        const item = new DeckTreeItem(
          wt.branch,
          vscode.TreeItemCollapsibleState.None,
          'worktree',
          wt,
        );
        item.description = wt.isMain ? 'main worktree' : path.basename(wt.path);
        item.tooltip = wt.path;
        item.iconPath = new vscode.ThemeIcon(wt.isMain ? 'git-branch' : 'git-pull-request-create');
        return item;
      });
    }

    return [];
  }
}

export class SessionsTreeProvider implements vscode.TreeDataProvider<DeckTreeItem> {
  private readonly emitter = new vscode.EventEmitter<DeckTreeItem | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private snapshot: DaemonStateSnapshot | null = null;

  update(snapshot: DaemonStateSnapshot | null): void {
    this.snapshot = snapshot;
    this.emitter.fire(undefined);
  }

  getTreeItem(element: DeckTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: DeckTreeItem): DeckTreeItem[] {
    if (!this.snapshot || this.snapshot.sessions.length === 0) {
      return [
        new DeckTreeItem(
          'No agent sessions yet (send a Telegram message)',
          vscode.TreeItemCollapsibleState.None,
          'info',
        ),
      ];
    }

    if (!element) {
      return this.snapshot.sessions.map((session: AgentSession) => {
        const hasFiles = session.modifiedFiles.length > 0;
        const item = new DeckTreeItem(
          session.title,
          hasFiles ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
          'session',
          session,
        );
        const unreadMark = session.unread ? '● ' : '';
        item.description = `${unreadMark}${session.engine} · ${session.status}`;
        item.tooltip = `Worktree: ${session.worktreePath}\nConversation: ${session.conversationId ?? 'pending'}`;
        item.iconPath = new vscode.ThemeIcon(
          session.status === 'running'
            ? 'sync~spin'
            : session.status === 'waiting_approval'
              ? 'shield'
              : session.status === 'failed'
                ? 'error'
                : 'comment-discussion',
        );
        return item;
      });
    }

    if (element.kind === 'session') {
      const session = element.payload as AgentSession;
      return session.modifiedFiles.map((filePath) => {
        const item = new DeckTreeItem(
          filePath,
          vscode.TreeItemCollapsibleState.None,
          'modifiedFile',
          { worktreePath: session.worktreePath, filePath, sessionId: session.id },
        );
        item.description = 'Click to review diff';
        item.iconPath = new vscode.ThemeIcon('diff-modified');
        item.command = {
          command: 'agentdeck.reviewDiff',
          title: 'Review File Diff',
          arguments: [item],
        };
        return item;
      });
    }

    return [];
  }
}

export class ApprovalsTreeProvider implements vscode.TreeDataProvider<DeckTreeItem> {
  private readonly emitter = new vscode.EventEmitter<DeckTreeItem | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private snapshot: DaemonStateSnapshot | null = null;

  update(snapshot: DaemonStateSnapshot | null): void {
    this.snapshot = snapshot;
    this.emitter.fire(undefined);
  }

  getTreeItem(element: DeckTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): DeckTreeItem[] {
    const pending = (this.snapshot?.approvals ?? []).filter((a: ApprovalRequest) => a.status === 'pending');
    if (pending.length === 0) {
      return [
        new DeckTreeItem('No pending approvals', vscode.TreeItemCollapsibleState.None, 'info'),
      ];
    }

    return pending.map((approval: ApprovalRequest) => {
      const item = new DeckTreeItem(
        `${approval.toolName}: ${approval.commandOrTarget}`,
        vscode.TreeItemCollapsibleState.None,
        'approval',
        approval,
      );
      item.description = approval.riskLevel.toUpperCase();
      item.tooltip = approval.reason;
      item.iconPath = new vscode.ThemeIcon('warning');
      return item;
    });
  }
}

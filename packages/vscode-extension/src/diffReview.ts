import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';

const execFileAsync = promisify(execFile);

export const GIT_HEAD_SCHEME = 'agentdeck-git-head';

export class GitHeadContentProvider implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const params = new URLSearchParams(uri.query);
    const worktreePath = params.get('cwd') || '';
    const relPath = params.get('file') || '';
    if (!worktreePath || !relPath) {
      return '';
    }
    try {
      const { stdout } = await execFileAsync('git', ['show', `HEAD:${relPath}`], {
        cwd: worktreePath,
        maxBuffer: 10 * 1024 * 1024,
      });
      return stdout;
    } catch {
      // Newly created file has no HEAD revision
      return '';
    }
  }
}

export async function openNativeDiffReview(worktreePath: string, relFilePath: string): Promise<void> {
  const headUri = vscode.Uri.parse(
    `${GIT_HEAD_SCHEME}:/${relFilePath}?cwd=${encodeURIComponent(worktreePath)}&file=${encodeURIComponent(relFilePath)}`,
  );
  const workingUri = vscode.Uri.file(path.join(worktreePath, relFilePath));
  const title = `AgentDeck Diff: ${relFilePath} (HEAD ↔ Worktree)`;
  await vscode.commands.executeCommand('vscode.diff', headUri, workingUri, title);
}

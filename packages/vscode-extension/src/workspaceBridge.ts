import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import type { DiagnosticItem, WorkspaceContextSnapshot } from '../../protocol/src/index';

const execFileAsync = promisify(execFile);

export class WorkspaceBridge {
  readonly windowId = `vsc_${crypto.randomBytes(4).toString('hex')}`;

  getPrimaryRootPath(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  getWorkspaceName(): string {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return folder ? folder.name : 'untitled';
  }

  async detectGitBranch(rootPath: string): Promise<string | undefined> {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: rootPath,
        timeout: 3000,
      });
      return stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  captureContextSnapshot(): WorkspaceContextSnapshot | null {
    const rootPath = this.getPrimaryRootPath();
    if (!rootPath) {
      return null;
    }

    const editor = vscode.window.activeTextEditor;
    let activeFile: string | undefined;
    let selectionText: string | undefined;
    let selectionRange: { startLine: number; endLine: number } | undefined;

    if (editor) {
      activeFile = path.relative(rootPath, editor.document.uri.fsPath);
      if (!editor.selection.isEmpty) {
        selectionText = editor.document.getText(editor.selection);
        selectionRange = {
          startLine: editor.selection.start.line + 1,
          endLine: editor.selection.end.line + 1,
        };
      }
    }

    const diagnostics: DiagnosticItem[] = [];
    for (const [uri, list] of vscode.languages.getDiagnostics()) {
      for (const diag of list) {
        if (
          diag.severity !== vscode.DiagnosticSeverity.Error &&
          diag.severity !== vscode.DiagnosticSeverity.Warning
        ) {
          continue;
        }
        diagnostics.push({
          file: path.relative(rootPath, uri.fsPath),
          line: diag.range.start.line + 1,
          column: diag.range.start.character + 1,
          severity: diag.severity === vscode.DiagnosticSeverity.Error ? 'error' : 'warning',
          message: diag.message,
          source: diag.source,
        });
      }
    }

    return {
      windowId: this.windowId,
      rootPath,
      activeFile,
      selectionText,
      selectionRange,
      diagnostics: diagnostics.slice(0, 20),
      capturedAt: Date.now(),
    };
  }
}

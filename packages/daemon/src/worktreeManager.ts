import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DiffFileSummary, WorktreeInfo } from '../../protocol/src/index';

const execFileAsync = promisify(execFile);

export function sanitizeBranchSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9/_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return cleaned || `task-${Date.now().toString(36)}`;
}

export class GitWorktreeManager {
  constructor(private readonly worktreeBaseDir: string) {}

  private async runGit(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout;
  }

  async listWorktrees(repoRoot: string): Promise<WorktreeInfo[]> {
    try {
      const raw = await this.runGit(repoRoot, ['worktree', 'list', '--porcelain']);
      const blocks = raw.trim().split(/\n\s*\n/).filter(Boolean);
      const list: WorktreeInfo[] = [];

      blocks.forEach((block, index) => {
        const lines = block.split('\n');
        let wtPath = '';
        let branch = 'HEAD';
        for (const line of lines) {
          if (line.startsWith('worktree ')) {
            wtPath = line.slice('worktree '.length).trim();
          } else if (line.startsWith('branch ')) {
            branch = line.slice('branch '.length).replace('refs/heads/', '').trim();
          }
        }
        if (wtPath) {
          list.push({
            id: `wt-${Buffer.from(wtPath).toString('base64url').slice(0, 12)}`,
            repoRoot,
            path: wtPath,
            branch,
            isMain: index === 0,
            createdAt: Date.now(),
          });
        }
      });

      return list;
    } catch {
      return [
        {
          id: `wt-main`,
          repoRoot,
          path: repoRoot,
          branch: 'main',
          isMain: true,
          createdAt: Date.now(),
        },
      ];
    }
  }

  async createWorktree(repoRoot: string, taskName: string, baseBranch?: string): Promise<WorktreeInfo> {
    const slug = sanitizeBranchSlug(taskName);
    const branch = slug.startsWith('agent/') ? slug : `agent/${slug}`;
    const repoName = path.basename(repoRoot);
    const targetDir = path.join(this.worktreeBaseDir, repoName, slug.replace(/\//g, '-'));

    fs.mkdirSync(path.dirname(targetDir), { recursive: true });

    const args = ['worktree', 'add', '-b', branch, targetDir];
    if (baseBranch) {
      args.push(baseBranch);
    }

    await this.runGit(repoRoot, args);

    return {
      id: `wt-${Buffer.from(targetDir).toString('base64url').slice(0, 12)}`,
      repoRoot,
      path: targetDir,
      branch,
      isMain: false,
      createdAt: Date.now(),
      dirtyFilesCount: 0,
    };
  }

  async removeWorktree(repoRoot: string, worktreePath: string, force = false): Promise<void> {
    const args = ['worktree', 'remove'];
    if (force) {
      args.push('--force');
    }
    args.push(worktreePath);
    await this.runGit(repoRoot, args);
  }

  async getDiffSummary(cwd: string): Promise<{ statText: string; files: DiffFileSummary[] }> {
    try {
      const statText = (await this.runGit(cwd, ['diff', '--stat'])).trim() || 'Working tree clean.';
      const numstat = (await this.runGit(cwd, ['diff', '--numstat'])).trim();
      const files: DiffFileSummary[] = [];

      if (numstat) {
        for (const line of numstat.split('\n')) {
          const [addRaw, delRaw, filePath] = line.split('\t');
          if (!filePath) continue;
          const additions = Number.parseInt(addRaw, 10) || 0;
          const deletions = Number.parseInt(delRaw, 10) || 0;
          let hunkPreview = '';
          try {
            hunkPreview = (await this.runGit(cwd, ['diff', '-U3', '--', filePath])).slice(0, 2000);
          } catch {
            hunkPreview = '';
          }
          files.push({
            filePath,
            additions,
            deletions,
            status: 'modified',
            hunkPreview,
          });
        }
      }

      return { statText, files };
    } catch {
      return { statText: 'Unable to read git diff (not a git repository).', files: [] };
    }
  }
}

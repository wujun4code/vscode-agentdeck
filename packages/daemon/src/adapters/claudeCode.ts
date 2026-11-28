import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentAdapter, AgentEvent, RunTurnInput } from '../../../protocol/src/index';
import {
  buildClaudeCodeArgs,
  parseClaudeCodeStreamLine,
  type ClaudePermissionMode,
} from './claudeCodeParser';

export { buildClaudeCodeArgs, parseClaudeCodeStreamLine, type ClaudePermissionMode };

const execFileAsync = promisify(execFile);

export interface ClaudeCodeAdapterOptions {
  binaryPath?: string;
  model?: string;
  permissionMode?: ClaudePermissionMode;
  extraArgs?: string[];
}

export class ClaudeCodeCliAdapter implements AgentAdapter {
  readonly id = 'claude-code' as const;
  readonly displayName = 'Claude Code CLI (claude)';
  private readonly binaryPath: string;
  private readonly model?: string;
  private readonly permissionMode: ClaudePermissionMode;
  private readonly extraArgs: string[];

  constructor(options: ClaudeCodeAdapterOptions = {}) {
    this.binaryPath = options.binaryPath || 'claude';
    this.model = options.model || undefined;
    this.permissionMode = options.permissionMode || 'acceptEdits';
    this.extraArgs = options.extraArgs || [];
  }

  async isAvailable(): Promise<boolean> {
    try {
      await execFileAsync(this.binaryPath, ['--version'], { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  async *runTurn(input: RunTurnInput): AsyncIterable<AgentEvent> {
    const args = buildClaudeCodeArgs({
      prompt: input.prompt,
      conversationId: input.conversationId,
      continueLatest: input.continueLatest,
      contextPrefix: input.contextPrefix,
      model: this.model,
      permissionMode: this.permissionMode,
      extraArgs: this.extraArgs,
    });

    const child = spawn(this.binaryPath, args, {
      cwd: input.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    });

    const queue: AgentEvent[] = [];
    let wakeUp: (() => void) | null = null;
    let finished = false;
    let stdoutBuffer = '';
    let stderrBuffer = '';
    let sawDone = false;

    const pushEvent = (event: AgentEvent) => {
      if (event.type === 'done') {
        sawDone = true;
      }
      queue.push(event);
      if (wakeUp) {
        const fn = wakeUp;
        wakeUp = null;
        fn();
      }
    };

    const onAbort = () => {
      if (!child.killed) {
        child.kill('SIGINT');
      }
    };
    input.signal.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutBuffer += chunk;
      let nl = stdoutBuffer.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuffer.slice(0, nl);
        stdoutBuffer = stdoutBuffer.slice(nl + 1);
        for (const ev of parseClaudeCodeStreamLine(line)) {
          pushEvent(ev);
        }
        nl = stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrBuffer += chunk;
      if (/approve|allow|permission|confirm/i.test(chunk) && input.onApprovalRequest) {
        const summary = chunk.trim().slice(0, 240);
        void input
          .onApprovalRequest({
            toolName: 'claude_permission',
            commandOrTarget: summary,
            reason: 'Claude Code CLI requested interactive approval on stderr.',
            riskLevel: 'high',
          })
          .then((decision) => {
            if (child.stdin.writable) {
              child.stdin.write(decision === 'approved' ? 'y\n' : 'n\n');
            }
          });
      }
    });

    child.on('error', (err) => {
      pushEvent({
        type: 'error',
        message: `Failed to launch "${this.binaryPath}": ${err.message}`,
      });
      finished = true;
      if (wakeUp) {
        const fn = wakeUp;
        wakeUp = null;
        fn();
      }
    });

    child.on('close', (code) => {
      if (stdoutBuffer.trim()) {
        for (const ev of parseClaudeCodeStreamLine(stdoutBuffer)) {
          pushEvent(ev);
        }
      }
      if (input.signal.aborted) {
        pushEvent({ type: 'error', message: 'Claude Code task cancelled by user.' });
      } else if (code !== 0 && !sawDone) {
        pushEvent({
          type: 'error',
          message: stderrBuffer.trim() || `claude exited with code ${code}`,
        });
      } else if (!sawDone) {
        pushEvent({ type: 'done' });
      }
      finished = true;
      if (wakeUp) {
        const fn = wakeUp;
        wakeUp = null;
        fn();
      }
    });

    try {
      while (!finished || queue.length > 0) {
        if (queue.length > 0) {
          yield queue.shift()!;
        } else {
          await new Promise<void>((resolve) => {
            wakeUp = resolve;
          });
        }
      }
    } finally {
      input.signal.removeEventListener('abort', onAbort);
    }
  }
}

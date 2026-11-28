import type { AgentEvent } from '../../../protocol/src/index';

export interface BuildCodexArgsInput {
  prompt: string;
  conversationId?: string;
  continueLatest?: boolean;
  contextPrefix?: string;
  model?: string;
  sandboxMode?: 'read-only' | 'workspace-write' | 'danger-full-access';
  extraArgs?: string[];
}

export function buildCodexArgs(input: BuildCodexArgsInput): string[] {
  const fullPrompt = input.contextPrefix
    ? `${input.contextPrefix.trim()}\n\n---\nUser Instruction:\n${input.prompt}`
    : input.prompt;

  const args: string[] = ['exec'];

  if (input.conversationId) {
    args.push('resume', input.conversationId, '--json');
  } else if (input.continueLatest) {
    args.push('resume', '--last', '--json');
  } else {
    args.push('--json');
    if (input.sandboxMode) {
      args.push('--sandbox', input.sandboxMode);
    }
  }

  if (input.model) {
    args.push('-m', input.model);
  }

  if (input.extraArgs && input.extraArgs.length > 0) {
    args.push(...input.extraArgs);
  }

  args.push(fullPrompt);
  return args;
}

export function parseCodexStreamLine(rawLine: string): AgentEvent[] {
  const line = rawLine.trim();
  if (!line) {
    return [];
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return [{ type: 'text_delta', text: `${line}\n` }];
  }

  const events: AgentEvent[] = [];
  const eventType = String(parsed.type ?? '').toLowerCase();

  const threadId =
    (typeof parsed.thread_id === 'string' && parsed.thread_id) ||
    (typeof parsed.session_id === 'string' && parsed.session_id);

  if (threadId) {
    events.push({ type: 'conversation_id', conversationId: threadId });
  }

  if (eventType === 'thread.started' || eventType === 'turn.started') {
    return events;
  }

  if (eventType === 'item.started' || eventType === 'item.updated' || eventType === 'item.completed') {
    const item = parsed.item as Record<string, unknown> | undefined;
    if (!item || typeof item !== 'object') {
      return events;
    }

    const itemType = String(item.type ?? '').toLowerCase();

    if (itemType === 'agent_message' || itemType === 'assistant_message') {
      const text = typeof item.text === 'string' ? item.text : '';
      if (text && eventType === 'item.completed') {
        events.push({ type: 'text_delta', text });
      }
      return events;
    }

    if (itemType === 'command_execution') {
      const command = String(item.command ?? 'shell command');
      const status = String(item.status ?? '');
      if (eventType === 'item.started') {
        events.push({
          type: 'tool_call',
          toolName: 'codex_shell',
          summary: command,
        });
      } else if (eventType === 'item.completed' && status === 'failed') {
        events.push({
          type: 'tool_call',
          toolName: 'codex_shell_failed',
          summary: `${command} (exit ${String(item.exit_code ?? 1)})`,
        });
      }
      return events;
    }

    if (itemType === 'file_change' && eventType === 'item.completed') {
      const changes = Array.isArray(item.changes) ? item.changes : [];
      if (changes.length > 0) {
        for (const change of changes) {
          const rec = change as Record<string, unknown>;
          const filePath = typeof rec.path === 'string' ? rec.path : '';
          const kind = String(rec.kind ?? 'modify');
          if (filePath) {
            events.push({
              type: 'tool_call',
              toolName: `file_${kind}`,
              summary: `${kind} ${filePath}`,
              filePath,
            });
            events.push({ type: 'file_modified', filePath });
          }
        }
      } else if (typeof item.path === 'string' && item.path) {
        events.push({
          type: 'tool_call',
          toolName: 'file_change',
          summary: `modify ${item.path}`,
          filePath: item.path,
        });
        events.push({ type: 'file_modified', filePath: item.path });
      }
      return events;
    }

    if (itemType === 'approval_required' || itemType === 'exec_approval_request') {
      events.push({
        type: 'approval_needed',
        toolName: String(item.tool ?? 'codex_shell'),
        commandOrTarget: String(item.command ?? item.target ?? 'Codex execution request'),
        reason: String(item.reason ?? 'Codex CLI requested approval before running command.'),
        riskLevel: item.riskLevel === 'high' || item.riskLevel === 'low' ? item.riskLevel : 'medium',
      });
      return events;
    }

    return events;
  }

  if (eventType === 'approval_required' || eventType === 'exec_approval_request') {
    events.push({
      type: 'approval_needed',
      toolName: String(parsed.tool ?? 'codex_shell'),
      commandOrTarget: String(parsed.command ?? parsed.target ?? 'Codex execution request'),
      reason: String(parsed.reason ?? 'Codex CLI requested approval before running command.'),
      riskLevel: parsed.riskLevel === 'high' || parsed.riskLevel === 'low' ? parsed.riskLevel : 'medium',
    });
    return events;
  }

  if (eventType === 'turn.completed') {
    events.push({ type: 'done', conversationId: threadId || undefined });
    return events;
  }

  if (eventType === 'turn.failed' || eventType === 'error') {
    const errObj = parsed.error as Record<string, unknown> | string | undefined;
    const message =
      (typeof errObj === 'object' && errObj && typeof errObj.message === 'string' && errObj.message) ||
      (typeof errObj === 'string' && errObj) ||
      (typeof parsed.message === 'string' && parsed.message) ||
      'Codex turn failed';
    events.push({ type: 'error', message });
    return events;
  }

  return events;
}

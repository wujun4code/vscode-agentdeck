import type { AgentEvent } from '../../../protocol/src/index';

export function buildAgyArgs(input: {
  prompt: string;
  conversationId?: string;
  continueLatest?: boolean;
  contextPrefix?: string;
  extraArgs?: string[];
}): string[] {
  const fullPrompt = input.contextPrefix
    ? `${input.contextPrefix.trim()}\n\n---\nUser Instruction:\n${input.prompt}`
    : input.prompt;

  const args: string[] = [];

  if (input.conversationId) {
    args.push('--conversation', input.conversationId);
  } else if (input.continueLatest) {
    args.push('-c');
  }

  args.push('-p', fullPrompt, '--output-format', 'stream-json');

  if (input.extraArgs && input.extraArgs.length > 0) {
    args.push(...input.extraArgs);
  }

  return args;
}

export function parseAgyStreamLine(rawLine: string): AgentEvent[] {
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
  const convId =
    (typeof parsed.conversation_id === 'string' && parsed.conversation_id) ||
    (typeof parsed.conversationId === 'string' && parsed.conversationId) ||
    (typeof parsed.session_id === 'string' && parsed.session_id);

  if (convId) {
    events.push({ type: 'conversation_id', conversationId: convId });
  }

  const eventType = String(parsed.type ?? parsed.event ?? '').toLowerCase();

  if (
    eventType === 'text_delta' ||
    eventType === 'content_block_delta' ||
    eventType === 'assistant_delta' ||
    eventType === 'message'
  ) {
    const delta =
      (typeof parsed.text === 'string' && parsed.text) ||
      (typeof parsed.delta === 'string' && parsed.delta) ||
      (typeof parsed.content === 'string' && parsed.content) ||
      (typeof (parsed.delta as Record<string, unknown> | undefined)?.text === 'string'
        ? String((parsed.delta as Record<string, unknown>).text)
        : '');
    if (delta) {
      events.push({ type: 'text_delta', text: delta });
    }
    return events;
  }

  if (eventType === 'tool_use' || eventType === 'tool_call') {
    const toolName = String(parsed.name ?? parsed.tool ?? parsed.toolName ?? 'tool');
    const summary = String(
      parsed.summary ?? parsed.command ?? parsed.path ?? JSON.stringify(parsed.input ?? {}),
    );
    const filePath =
      typeof parsed.filePath === 'string'
        ? parsed.filePath
        : typeof parsed.path === 'string'
          ? parsed.path
          : undefined;
    events.push({ type: 'tool_call', toolName, summary, filePath });
    if (filePath && /write|edit|patch|create/i.test(toolName)) {
      events.push({ type: 'file_modified', filePath });
    }
    return events;
  }

  if (eventType === 'file_modified' || eventType === 'file_edit') {
    const filePath = String(parsed.filePath ?? parsed.path ?? '');
    if (filePath) {
      events.push({ type: 'file_modified', filePath });
    }
    return events;
  }

  if (eventType === 'approval_required' || eventType === 'permission_request') {
    const toolName = String(parsed.tool ?? parsed.toolName ?? 'shell');
    const commandOrTarget = String(parsed.command ?? parsed.target ?? parsed.summary ?? 'Unknown action');
    const reason = String(parsed.reason ?? 'Antigravity requested permission to continue.');
    const riskRaw = String(parsed.riskLevel ?? 'medium').toLowerCase();
    const riskLevel = riskRaw === 'high' || riskRaw === 'low' ? riskRaw : 'medium';
    events.push({ type: 'approval_needed', toolName, commandOrTarget, reason, riskLevel });
    return events;
  }

  if (eventType === 'result' || eventType === 'done' || eventType === 'completed') {
    const finalText =
      (typeof parsed.result === 'string' && parsed.result) ||
      (typeof parsed.text === 'string' && parsed.text) ||
      undefined;
    events.push({ type: 'done', finalText, conversationId: convId || undefined });
    return events;
  }

  if (eventType === 'error') {
    events.push({ type: 'error', message: String(parsed.message ?? parsed.error ?? 'Unknown agy error') });
    return events;
  }

  if (typeof parsed.text === 'string' && parsed.text.length > 0) {
    events.push({ type: 'text_delta', text: parsed.text });
  }

  return events;
}

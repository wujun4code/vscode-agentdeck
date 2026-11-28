import type { AgentEvent } from '../../../protocol/src/index';

export type ClaudePermissionMode = 'default' | 'acceptEdits' | 'plan' | 'dontAsk';

export interface BuildClaudeCodeArgsInput {
  prompt: string;
  conversationId?: string;
  continueLatest?: boolean;
  contextPrefix?: string;
  model?: string;
  permissionMode?: ClaudePermissionMode;
  extraArgs?: string[];
}

export function buildClaudeCodeArgs(input: BuildClaudeCodeArgsInput): string[] {
  const fullPrompt = input.contextPrefix
    ? `${input.contextPrefix.trim()}\n\n---\nUser Instruction:\n${input.prompt}`
    : input.prompt;

  const args: string[] = ['-p', '--output-format', 'stream-json', '--verbose'];

  if (input.permissionMode) {
    args.push('--permission-mode', input.permissionMode);
  }

  if (input.conversationId) {
    args.push('--resume', input.conversationId);
  } else if (input.continueLatest) {
    args.push('--continue');
  }

  if (input.model) {
    args.push('--model', input.model);
  }

  if (input.extraArgs && input.extraArgs.length > 0) {
    args.push(...input.extraArgs);
  }

  args.push(fullPrompt);
  return args;
}

const FILE_EDIT_TOOLS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'str_replace_editor']);

function extractToolFilePath(input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  const candidate = input.file_path ?? input.path ?? input.notebook_path ?? input.target_file;
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
}

function summarizeToolUse(name: string, input: Record<string, unknown> | undefined): string {
  if (!input) return name;
  if (typeof input.command === 'string' && input.command.trim()) {
    return input.command.trim();
  }
  const filePath = extractToolFilePath(input);
  if (filePath) {
    return filePath;
  }
  if (typeof input.pattern === 'string' && input.pattern.trim()) {
    return input.pattern.trim();
  }
  if (typeof input.query === 'string' && input.query.trim()) {
    return input.query.trim();
  }
  return JSON.stringify(input).slice(0, 140);
}

export function parseClaudeCodeStreamLine(rawLine: string): AgentEvent[] {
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
  const sessionId =
    (typeof parsed.session_id === 'string' && parsed.session_id) ||
    (typeof parsed.conversation_id === 'string' && parsed.conversation_id);

  if (sessionId) {
    events.push({ type: 'conversation_id', conversationId: sessionId });
  }

  if (eventType === 'system') {
    return events;
  }

  if (eventType === 'content_block_delta') {
    const delta = parsed.delta as Record<string, unknown> | undefined;
    if (delta && typeof delta.text === 'string' && delta.text) {
      events.push({ type: 'text_delta', text: delta.text });
    }
    return events;
  }

  if (eventType === 'assistant') {
    const message = parsed.message as Record<string, unknown> | undefined;
    const content = Array.isArray(message?.content) ? message.content : [];
    for (const block of content) {
      const rec = block as Record<string, unknown>;
      const blockType = String(rec.type ?? '').toLowerCase();
      if (blockType === 'text' && typeof rec.text === 'string' && rec.text) {
        events.push({ type: 'text_delta', text: rec.text });
      } else if (blockType === 'tool_use') {
        const toolName = String(rec.name ?? 'tool');
        const toolInput =
          rec.input && typeof rec.input === 'object'
            ? (rec.input as Record<string, unknown>)
            : undefined;
        const filePath = extractToolFilePath(toolInput);
        events.push({
          type: 'tool_call',
          toolName,
          summary: summarizeToolUse(toolName, toolInput),
          filePath,
        });
        if (filePath && FILE_EDIT_TOOLS.has(toolName.toLowerCase())) {
          events.push({ type: 'file_modified', filePath });
        }
      }
    }
    return events;
  }

  if (eventType === 'control_request' || eventType === 'approval_required') {
    const req = (parsed.request as Record<string, unknown> | undefined) ?? parsed;
    const toolName = String(req.tool_name ?? req.tool ?? 'claude_tool');
    const toolInput =
      req.input && typeof req.input === 'object'
        ? (req.input as Record<string, unknown>)
        : undefined;
    const commandOrTarget =
      (typeof req.command === 'string' && req.command) ||
      (typeof req.target === 'string' && req.target) ||
      summarizeToolUse(toolName, toolInput);
    events.push({
      type: 'approval_needed',
      toolName,
      commandOrTarget,
      reason: String(req.reason ?? 'Claude Code CLI requested permission to proceed.'),
      riskLevel: req.riskLevel === 'high' || req.riskLevel === 'low' ? req.riskLevel : 'medium',
    });
    return events;
  }

  if (eventType === 'result') {
    const isError = parsed.is_error === true || String(parsed.subtype ?? '').toLowerCase() === 'error';
    const resultText = typeof parsed.result === 'string' ? parsed.result : undefined;
    if (isError) {
      events.push({
        type: 'error',
        message: resultText || String(parsed.error ?? 'Claude Code turn failed'),
      });
    } else {
      events.push({
        type: 'done',
        finalText: resultText,
        conversationId: sessionId || undefined,
      });
    }
    return events;
  }

  if (eventType === 'error') {
    const errObj = parsed.error as Record<string, unknown> | string | undefined;
    const message =
      (typeof errObj === 'object' && errObj && typeof errObj.message === 'string' && errObj.message) ||
      (typeof errObj === 'string' && errObj) ||
      (typeof parsed.message === 'string' && parsed.message) ||
      'Claude Code error';
    events.push({ type: 'error', message });
    return events;
  }

  return events;
}

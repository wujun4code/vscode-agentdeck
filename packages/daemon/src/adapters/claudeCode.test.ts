import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClaudeCodeArgs, parseClaudeCodeStreamLine } from './claudeCodeParser';

test('buildClaudeCodeArgs builds fresh, resume, and continue headless stream-json flags', () => {
  const fresh = buildClaudeCodeArgs({
    prompt: 'Fix auth middleware tests',
    contextPrefix: '[VS Code Context]\nActive file: src/auth.ts',
    permissionMode: 'acceptEdits',
    model: 'claude-sonnet-4-5',
  });
  assert.deepEqual(fresh.slice(0, 8), [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'acceptEdits',
    '--model',
    'claude-sonnet-4-5',
  ]);
  assert.match(fresh[fresh.length - 1], /Active file: src\/auth\.ts/);
  assert.match(fresh[fresh.length - 1], /Fix auth middleware tests/);

  const resumed = buildClaudeCodeArgs({
    prompt: 'Add edge case tests',
    conversationId: 'cc_sess_98f2a1',
    permissionMode: 'dontAsk',
  });
  assert.deepEqual(resumed, [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'dontAsk',
    '--resume',
    'cc_sess_98f2a1',
    'Add edge case tests',
  ]);

  const continued = buildClaudeCodeArgs({
    prompt: 'Continue refactoring',
    continueLatest: true,
  });
  assert.ok(continued.includes('--continue'));
});

test('parseClaudeCodeStreamLine decodes system init, assistant text/tool_use, file edits, approval, and result', () => {
  const initEv = parseClaudeCodeStreamLine(
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 'cc_sess_01' }),
  );
  assert.deepEqual(initEv, [{ type: 'conversation_id', conversationId: 'cc_sess_01' }]);

  const assistantEv = parseClaudeCodeStreamLine(
    JSON.stringify({
      type: 'assistant',
      session_id: 'cc_sess_01',
      message: {
        content: [
          { type: 'text', text: 'Inspecting authToken.ts...' },
          { type: 'tool_use', name: 'Edit', input: { file_path: 'src/middleware/authToken.ts' } },
          { type: 'tool_use', name: 'Bash', input: { command: 'npm test' } },
        ],
      },
    }),
  );
  assert.equal(assistantEv[0].type, 'conversation_id');
  assert.deepEqual(assistantEv[1], { type: 'text_delta', text: 'Inspecting authToken.ts...' });
  assert.deepEqual(assistantEv[2], {
    type: 'tool_call',
    toolName: 'Edit',
    summary: 'src/middleware/authToken.ts',
    filePath: 'src/middleware/authToken.ts',
  });
  assert.deepEqual(assistantEv[3], {
    type: 'file_modified',
    filePath: 'src/middleware/authToken.ts',
  });
  assert.deepEqual(assistantEv[4], {
    type: 'tool_call',
    toolName: 'Bash',
    summary: 'npm test',
    filePath: undefined,
  });

  const approvalEv = parseClaudeCodeStreamLine(
    JSON.stringify({
      type: 'control_request',
      request: {
        tool_name: 'Bash',
        input: { command: 'rm -rf dist' },
        reason: 'Clean build output',
        riskLevel: 'high',
      },
    }),
  );
  assert.deepEqual(approvalEv, [
    {
      type: 'approval_needed',
      toolName: 'Bash',
      commandOrTarget: 'rm -rf dist',
      reason: 'Clean build output',
      riskLevel: 'high',
    },
  ]);

  const resultEv = parseClaudeCodeStreamLine(
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      session_id: 'cc_sess_01',
      result: 'All tests passed.',
    }),
  );
  assert.equal(resultEv[0].type, 'conversation_id');
  assert.deepEqual(resultEv[1], {
    type: 'done',
    finalText: 'All tests passed.',
    conversationId: 'cc_sess_01',
  });
});

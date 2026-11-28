import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCodexArgs, parseCodexStreamLine } from './codexParser';

test('buildCodexArgs constructs fresh codex exec --json and resume thread_id commands', () => {
  const fresh = buildCodexArgs({
    prompt: 'Write unit tests for authToken',
    sandboxMode: 'workspace-write',
    model: 'gpt-5-codex',
  });
  assert.deepEqual(fresh, [
    'exec',
    '--json',
    '--sandbox',
    'workspace-write',
    '-m',
    'gpt-5-codex',
    'Write unit tests for authToken',
  ]);

  const resumed = buildCodexArgs({
    prompt: 'Also cover expired token edge case',
    conversationId: '0199a213-81c0-7800-8aa1-bbab2a035a53',
  });
  assert.deepEqual(resumed, [
    'exec',
    'resume',
    '0199a213-81c0-7800-8aa1-bbab2a035a53',
    '--json',
    'Also cover expired token edge case',
  ]);

  const cont = buildCodexArgs({
    prompt: 'Run npm test',
    continueLatest: true,
  });
  assert.deepEqual(cont, ['exec', 'resume', '--last', '--json', 'Run npm test']);
});

test('parseCodexStreamLine decodes thread.started, command_execution, file_change, agent_message, and turn.completed', () => {
  assert.deepEqual(
    parseCodexStreamLine(
      JSON.stringify({ type: 'thread.started', thread_id: '0199a213-81c0-7800-8aa1-bbab2a035a53' }),
    ),
    [{ type: 'conversation_id', conversationId: '0199a213-81c0-7800-8aa1-bbab2a035a53' }],
  );

  assert.deepEqual(
    parseCodexStreamLine(
      JSON.stringify({
        type: 'item.started',
        item: { id: 'item_1', type: 'command_execution', command: 'npm test', status: 'in_progress' },
      }),
    ),
    [{ type: 'tool_call', toolName: 'codex_shell', summary: 'npm test' }],
  );

  const fileEvents = parseCodexStreamLine(
    JSON.stringify({
      type: 'item.completed',
      item: {
        id: 'item_2',
        type: 'file_change',
        changes: [{ path: 'src/middleware/authToken.test.ts', kind: 'update' }],
      },
    }),
  );
  assert.equal(fileEvents.length, 2);
  assert.equal(fileEvents[0].type, 'tool_call');
  assert.deepEqual(fileEvents[1], {
    type: 'file_modified',
    filePath: 'src/middleware/authToken.test.ts',
  });

  assert.deepEqual(
    parseCodexStreamLine(
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'item_3', type: 'agent_message', text: 'Added 4 unit tests and verified.' },
      }),
    ),
    [{ type: 'text_delta', text: 'Added 4 unit tests and verified.' }],
  );

  assert.deepEqual(
    parseCodexStreamLine(
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1200, output_tokens: 90 } }),
    ),
    [{ type: 'done', conversationId: undefined }],
  );
});

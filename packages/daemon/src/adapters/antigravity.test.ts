import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAgyArgs, parseAgyStreamLine } from './antigravity';

test('buildAgyArgs constructs headless stream-json flags with conversation resume and context', () => {
  const args = buildAgyArgs({
    prompt: 'Fix token expiry validation',
    conversationId: 'conv_9912',
    contextPrefix: 'Active file: src/auth.ts\nError line 42: exp is undefined',
  });

  assert.deepEqual(args.slice(0, 3), ['--conversation', 'conv_9912', '-p']);
  assert.match(args[3], /Active file: src\/auth\.ts/);
  assert.match(args[3], /Fix token expiry validation/);
  assert.deepEqual(args.slice(4), ['--output-format', 'stream-json']);
});

test('buildAgyArgs uses -c flag when continuing latest conversation without ID', () => {
  const args = buildAgyArgs({
    prompt: 'Add unit tests',
    continueLatest: true,
  });
  assert.deepEqual(args, ['-c', '-p', 'Add unit tests', '--output-format', 'stream-json']);
});

test('parseAgyStreamLine decodes conversation_id, text_delta, tool_call, approval_required and done', () => {
  const delta = parseAgyStreamLine(
    JSON.stringify({ type: 'text_delta', conversation_id: 'conv_abc', text: 'Inspecting auth...' }),
  );
  assert.equal(delta.length, 2);
  assert.deepEqual(delta[0], { type: 'conversation_id', conversationId: 'conv_abc' });
  assert.deepEqual(delta[1], { type: 'text_delta', text: 'Inspecting auth...' });

  const tool = parseAgyStreamLine(
    JSON.stringify({ type: 'tool_call', name: 'edit_file', path: 'src/auth.ts', summary: 'Patch JWT check' }),
  );
  assert.equal(tool.length, 2);
  assert.equal(tool[0].type, 'tool_call');
  assert.deepEqual(tool[1], { type: 'file_modified', filePath: 'src/auth.ts' });

  const approval = parseAgyStreamLine(
    JSON.stringify({
      type: 'approval_required',
      tool: 'run_shell',
      command: 'npm test',
      reason: 'Verify auth tests',
      riskLevel: 'medium',
    }),
  );
  assert.deepEqual(approval, [
    {
      type: 'approval_needed',
      toolName: 'run_shell',
      commandOrTarget: 'npm test',
      reason: 'Verify auth tests',
      riskLevel: 'medium',
    },
  ]);

  const fallback = parseAgyStreamLine('Plain text line from CLI');
  assert.deepEqual(fallback, [{ type: 'text_delta', text: 'Plain text line from CLI\n' }]);
});

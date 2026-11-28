import test from 'node:test';
import assert from 'node:assert/strict';
import { generateM1ConfigArtifacts, validateM1Setup } from './configGenerator';

test('validateM1Setup rejects empty or malformed Telegram Bot Token, User IDs, and CLI paths', () => {
  const emptyErrors = validateM1Setup({
    botToken: '',
    allowedUserIdsRaw: '',
    defaultEngine: 'antigravity',
    agyBinaryPath: '',
    codexBinaryPath: '',
    codexSandboxMode: 'workspace-write',
    claudeCodeBinaryPath: '',
    claudePermissionMode: 'acceptEdits',
    worktreeBaseDir: '',
    editThrottleMs: 1400,
    requireApprovalForShell: true,
  });

  assert.ok(emptyErrors.botToken);
  assert.ok(emptyErrors.allowedUserIdsRaw);
  assert.ok(emptyErrors.agyBinaryPath);
  assert.ok(emptyErrors.codexBinaryPath);
  assert.ok(emptyErrors.claudeCodeBinaryPath);
  assert.ok(emptyErrors.worktreeBaseDir);

  const badFormat = validateM1Setup({
    botToken: 'not-a-valid-token',
    allowedUserIdsRaw: 'alice, 123456',
    defaultEngine: 'codex',
    agyBinaryPath: 'agy',
    codexBinaryPath: 'codex',
    codexSandboxMode: 'workspace-write',
    claudeCodeBinaryPath: 'claude',
    claudePermissionMode: 'acceptEdits',
    worktreeBaseDir: '~/.agentdeck/worktrees',
    editThrottleMs: 1400,
    requireApprovalForShell: true,
  });
  assert.ok(badFormat.botToken);
  assert.ok(badFormat.allowedUserIdsRaw);
});

test('generateM1ConfigArtifacts outputs valid JSON containing antigravity, codex, and claudeCode config', () => {
  const validInput = {
    botToken: '7123456789:AAH_demoTokenValue1234567890abcd',
    allowedUserIdsRaw: '19842201, 20991188',
    defaultEngine: 'claude-code' as const,
    agyBinaryPath: 'agy',
    codexBinaryPath: 'codex',
    codexSandboxMode: 'workspace-write' as const,
    claudeCodeBinaryPath: 'claude',
    claudePermissionMode: 'acceptEdits' as const,
    worktreeBaseDir: '~/.agentdeck/worktrees',
    editThrottleMs: 1400,
    requireApprovalForShell: true,
  };

  assert.deepEqual(validateM1Setup(validInput), {});
  const artifacts = generateM1ConfigArtifacts(validInput);
  const parsed = JSON.parse(artifacts.daemonConfigJson);
  assert.equal(parsed.defaultEngine, 'claude-code');
  assert.deepEqual(parsed.telegram.allowedUserIds, ['19842201', '20991188']);
  assert.equal(parsed.antigravity.binaryPath, 'agy');
  assert.equal(parsed.codex.binaryPath, 'codex');
  assert.equal(parsed.codex.sandboxMode, 'workspace-write');
  assert.equal(parsed.claudeCode.binaryPath, 'claude');
  assert.equal(parsed.claudeCode.permissionMode, 'acceptEdits');
  assert.match(artifacts.bootstrapCommand, /setup-m1\.sh/);
  assert.match(artifacts.bootstrapCommand, /19842201,20991188/);
});

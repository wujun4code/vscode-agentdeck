#!/usr/bin/env node
import net from 'node:net';
import {
  NdjsonFrameDecoder,
  PROTOCOL_VERSION,
  createRpcRequest,
  encodeRpcFrame,
} from '../../protocol/src/index';
import { AntigravityCliAdapter } from './adapters/antigravity';
import { ClaudeCodeCliAdapter } from './adapters/claudeCode';
import { CodexCliAdapter } from './adapters/codex';
import { TelegramGateway } from './channels/telegram';
import { loadDaemonConfig, writeDefaultConfig } from './config';
import { AgentDeckOrchestrator } from './orchestrator';
import { DaemonRpcServer } from './rpcServer';
import { StateStore } from './store';
import { GitWorktreeManager } from './worktreeManager';

async function rpcOneShot(socketPath: string, method: string, params?: Record<string, unknown>) {
  return new Promise<unknown>((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    const decoder = new NdjsonFrameDecoder();
    socket.setEncoding('utf8');

    socket.on('connect', () => {
      socket.write(encodeRpcFrame(createRpcRequest(1, method, params)));
    });

    socket.on('data', (chunk: string) => {
      const { messages } = decoder.push(chunk);
      if (messages.length > 0) {
        socket.end();
        resolve(messages[0]);
      }
    });

    socket.on('error', reject);
  });
}

async function startDaemon(): Promise<void> {
  const config = loadDaemonConfig();
  const store = new StateStore(config.stateFile);
  const worktreeManager = new GitWorktreeManager(config.worktreeBaseDir);
  const antigravity = new AntigravityCliAdapter({
    binaryPath: config.antigravity.binaryPath,
    extraArgs: config.antigravity.extraArgs,
  });
  const codex = new CodexCliAdapter({
    binaryPath: config.codex.binaryPath,
    model: config.codex.model,
    sandboxMode: config.codex.sandboxMode,
    extraArgs: config.codex.extraArgs,
  });
  const claudeCode = new ClaudeCodeCliAdapter({
    binaryPath: config.claudeCode.binaryPath,
    model: config.claudeCode.model,
    permissionMode: config.claudeCode.permissionMode,
    extraArgs: config.claudeCode.extraArgs,
  });

  let rpcServer: DaemonRpcServer;

  const orchestrator = new AgentDeckOrchestrator({
    allowedTelegramUserIds: config.telegram.allowedUserIds,
    defaultEngine: config.defaultEngine,
    store,
    worktreeService: worktreeManager,
    adapters: [antigravity, codex, claudeCode],
    events: {
      onBroadcast: (method, params) => rpcServer?.broadcast(method, params),
      requestWorkspaceContext: (wsPath) => rpcServer.requestWorkspaceContext(wsPath),
    },
  });

  const telegram = new TelegramGateway(
    {
      botToken: config.telegram.botToken,
      pollTimeoutSec: config.telegram.pollTimeoutSec,
      editThrottleMs: config.telegram.editThrottleMs,
    },
    orchestrator,
  );

  const shutdown = async () => {
    telegram.stop();
    await rpcServer.stop();
    process.exit(0);
  };

  rpcServer = new DaemonRpcServer(config.socketPath, orchestrator, () => {
    void shutdown();
  });
  rpcServer.attachChannelSink(telegram);

  await rpcServer.start();
  if (config.telegram.enabled) {
    await telegram.start();
  }

  console.log(
    `[AgentDeck Daemon] Listening on ${config.socketPath} (protocol ${PROTOCOL_VERSION}, telegram=${config.telegram.enabled ? 'on' : 'off'})`,
  );

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function main(): Promise<void> {
  const cmd = process.argv[2] || 'start';
  const config = loadDaemonConfig();

  if (cmd === 'start') {
    await startDaemon();
    return;
  }

  if (cmd === 'init') {
    const botToken = process.argv[3] || process.env.TELEGRAM_BOT_TOKEN || '';
    const allowedUsers = (process.argv[4] || process.env.TELEGRAM_ALLOWED_USER_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const saved = writeDefaultConfig({ botToken, allowedUserIds: allowedUsers });
    console.log(`Saved AgentDeck config to ${saved}`);
    return;
  }

  if (cmd === 'status') {
    try {
      const res = await rpcOneShot(config.socketPath, 'state.get');
      console.log(JSON.stringify(res, null, 2));
    } catch {
      console.log('AgentDeck Daemon is not running.');
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'stop') {
    try {
      await rpcOneShot(config.socketPath, 'daemon.shutdown');
      console.log('AgentDeck Daemon stopped.');
    } catch {
      console.log('AgentDeck Daemon was not running.');
    }
    return;
  }

  console.log('Usage: agentdeck-daemon <start|init|status|stop>');
}

void main();

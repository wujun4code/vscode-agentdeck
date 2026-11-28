import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { PROTOCOL_VERSION } from '../../protocol/src/index';
import { DaemonRpcClient } from './rpcClient';

export function resolveSocketPath(): string {
  const configured = vscode.workspace.getConfiguration('agentDeck').get<string>('socketPath')?.trim();
  if (configured) return configured;
  if (process.platform === 'win32') {
    return '\\\\.\\pipe\\agentdeck-daemon';
  }
  return path.join(os.homedir(), '.agentdeck', 'daemon.sock');
}

export function resolveDaemonEntry(extensionPath: string): string | null {
  const configured = vscode.workspace
    .getConfiguration('agentDeck')
    .get<string>('daemonEntryPath')
    ?.trim();
  if (configured && fs.existsSync(configured)) {
    return configured;
  }

  const candidates = [
    path.resolve(extensionPath, '../daemon/dist/index.mjs'),
    path.resolve(extensionPath, '../daemon/dist/index.js'),
    path.resolve(extensionPath, 'daemon/index.mjs'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export class DaemonManager {
  readonly socketPath: string;
  readonly client: DaemonRpcClient;

  constructor(private readonly extensionPath: string) {
    this.socketPath = resolveSocketPath();
    this.client = new DaemonRpcClient(this.socketPath);
  }

  async ensureConnected(): Promise<{ compatible: boolean; daemonPid: number }> {
    const connected = await this.tryConnectAndHandshake();
    if (connected) {
      return connected;
    }

    const autoStart = vscode.workspace
      .getConfiguration('agentDeck')
      .get<boolean>('autoStartDaemon', true);
    if (!autoStart) {
      throw new Error('AgentDeck Daemon is not running and autoStartDaemon is disabled.');
    }

    this.spawnDetachedDaemon();

    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise((r) => setTimeout(r, 250));
      const res = await this.tryConnectAndHandshake();
      if (res) {
        return res;
      }
    }

    throw new Error('Unable to connect to AgentDeck Daemon after spawning.');
  }

  private async tryConnectAndHandshake(): Promise<{ compatible: boolean; daemonPid: number } | null> {
    try {
      await this.client.connect(1500);
      const handshake = await this.client.call<{
        compatible: boolean;
        daemonProtocolVersion: string;
        daemonPid: number;
      }>('handshake', { protocolVersion: PROTOCOL_VERSION });

      if (!handshake.compatible) {
        // Prevent split-brain on extension upgrades by gracefully restarting a stale daemon.
        await this.client.call('daemon.shutdown').catch(() => undefined);
        this.client.disconnect();
        await new Promise((r) => setTimeout(r, 350));
        return null;
      }

      return { compatible: true, daemonPid: handshake.daemonPid };
    } catch {
      this.client.disconnect();
      return null;
    }
  }

  private spawnDetachedDaemon(): void {
    const entry = resolveDaemonEntry(this.extensionPath);
    if (!entry) {
      throw new Error(
        'Could not locate AgentDeck Daemon build. Run "npm run build" in packages/daemon or set agentDeck.daemonEntryPath.',
      );
    }

    const child = spawn(process.execPath, [entry, 'start'], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        AGENTDECK_SOCKET_PATH: this.socketPath,
      },
    });
    child.unref();
  }

  async stopDaemon(): Promise<void> {
    if (!this.client.isConnected) {
      await this.client.connect(1500);
    }
    await this.client.call('daemon.shutdown');
    this.client.disconnect();
  }
}

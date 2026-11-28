import fs from 'node:fs';
import path from 'node:path';
import type { AgentSession, ChannelBinding } from '../../protocol/src/index';

export interface PersistedState {
  bindings: Record<string, ChannelBinding>;
  sessions: Record<string, AgentSession>;
}

export class StateStore {
  private state: PersistedState = {
    bindings: {},
    sessions: {},
  };

  constructor(private readonly filePath: string) {
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) {
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedState>;
      this.state = {
        bindings: parsed.bindings ?? {},
        sessions: parsed.sessions ?? {},
      };
    } catch {
      this.state = { bindings: {}, sessions: {} };
    }
  }

  save(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  getBinding(threadKey: string): ChannelBinding | undefined {
    return this.state.bindings[threadKey];
  }

  setBinding(binding: ChannelBinding): void {
    this.state.bindings[binding.threadKey] = binding;
    this.save();
  }

  listBindings(): ChannelBinding[] {
    return Object.values(this.state.bindings);
  }

  getSession(sessionId: string): AgentSession | undefined {
    return this.state.sessions[sessionId];
  }

  upsertSession(session: AgentSession): void {
    this.state.sessions[session.id] = session;
    this.save();
  }

  listSessions(): AgentSession[] {
    return Object.values(this.state.sessions).sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

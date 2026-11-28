import type { ApprovalRequest, IncomingChannelMessage } from '../../../protocol/src/index';
import type { AgentDeckOrchestrator, ChannelReplySink } from '../orchestrator';

interface TelegramUser {
  id: number;
  username?: string;
}

interface TelegramMessage {
  message_id: number;
  message_thread_id?: number;
  from?: TelegramUser;
  chat: { id: number };
  text?: string;
  date: number;
}

interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: TelegramMessage;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface TelegramGatewayOptions {
  botToken: string;
  pollTimeoutSec?: number;
  editThrottleMs?: number;
}

export function chunkTelegramText(text: string, maxLen = 3900): string[] {
  if (text.length <= maxLen) {
    return [text];
  }
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > maxLen) {
    let splitAt = remaining.lastIndexOf('\n', maxLen);
    if (splitAt < maxLen * 0.5) {
      splitAt = maxLen;
    }
    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).trimStart();
  }
  if (remaining) {
    chunks.push(remaining);
  }
  return chunks;
}

export class TelegramGateway implements ChannelReplySink {
  private offset = 0;
  private running = false;
  private pollAbort: AbortController | null = null;
  private readonly lastEditAt = new Map<string, number>();
  private readonly approvalMessageMap = new Map<string, { chatId: string; messageId: number }>();

  constructor(
    private readonly options: TelegramGatewayOptions,
    private readonly orchestrator: AgentDeckOrchestrator,
  ) {}

  private get apiBase(): string {
    return `https://api.telegram.org/bot${this.options.botToken}`;
  }

  private async apiCall<T>(
    method: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    const res = await fetch(`${this.apiBase}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!data.ok) {
      throw new Error(`Telegram API ${method} failed: ${data.description ?? res.statusText}`);
    }
    return data.result as T;
  }

  async start(): Promise<void> {
    if (!this.options.botToken) {
      return;
    }
    this.running = true;
    this.orchestrator.setTelegramConnected(true);
    void this.pollLoop();
  }

  stop(): void {
    this.running = false;
    this.pollAbort?.abort();
    this.orchestrator.setTelegramConnected(false);
  }

  private async pollLoop(): Promise<void> {
    const timeout = this.options.pollTimeoutSec ?? 25;
    while (this.running) {
      this.pollAbort = new AbortController();
      try {
        const updates = await this.apiCall<TelegramUpdate[]>(
          'getUpdates',
          {
            offset: this.offset,
            timeout,
            allowed_updates: ['message', 'callback_query'],
          },
          this.pollAbort.signal,
        );

        for (const update of updates) {
          this.offset = Math.max(this.offset, update.update_id + 1);
          void this.handleUpdate(update);
        }
      } catch (err) {
        if (!this.running) break;
        console.error('[TelegramGateway] Poll error:', (err as Error).message);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  private async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      const cq = update.callback_query;
      const userId = String(cq.from.id);
      if (!this.orchestrator.isAuthorizedTelegramUser(userId)) {
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '未授权用户',
          show_alert: true,
        });
        return;
      }

      const data = cq.data ?? '';
      const [action, approvalId] = data.split(':');
      if ((action === 'approve' || action === 'deny') && approvalId) {
        const res = this.orchestrator.resolveApproval(
          {
            approvalId,
            decision: action === 'approve' ? 'approved' : 'denied',
            resolvedBy: 'telegram',
          },
          this,
        );
        await this.apiCall('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: res.ok
            ? action === 'approve'
              ? '已允许执行'
              : '已拒绝操作'
            : (res.reason ?? '该审批已处理'),
        });
      }
      return;
    }

    if (update.message?.text && update.message.from) {
      const incoming: IncomingChannelMessage = {
        channel: 'telegram',
        userId: String(update.message.from.id),
        username: update.message.from.username,
        chatId: String(update.message.chat.id),
        topicId: update.message.message_thread_id
          ? String(update.message.message_thread_id)
          : undefined,
        text: update.message.text,
        timestamp: update.message.date * 1000,
      };
      await this.orchestrator.handleIncomingChannelMessage(incoming, this);
    }
  }

  async sendText(target: { chatId: string; topicId?: string }, text: string): Promise<string> {
    const chunks = chunkTelegramText(text);
    let lastMsgId = '';
    for (const chunk of chunks) {
      const payload: Record<string, unknown> = {
        chat_id: target.chatId,
        text: chunk,
      };
      if (target.topicId) {
        payload.message_thread_id = Number(target.topicId);
      }
      const sent = await this.apiCall<{ message_id: number }>('sendMessage', payload);
      lastMsgId = String(sent.message_id);
    }
    return lastMsgId;
  }

  async updateStream(
    target: { chatId: string; topicId?: string; messageId?: string },
    text: string,
    isFinal: boolean,
  ): Promise<string | void> {
    const throttleMs = this.options.editThrottleMs ?? 1400;
    const key = `${target.chatId}:${target.messageId ?? 'new'}`;
    const now = Date.now();

    if (!isFinal && target.messageId) {
      const last = this.lastEditAt.get(key) ?? 0;
      if (now - last < throttleMs) {
        return target.messageId;
      }
    }

    const chunks = chunkTelegramText(text);
    const firstChunk = isFinal ? chunks[0] : `${chunks[0]}\n\n…`;

    if (!target.messageId) {
      const msgId = await this.sendText(target, firstChunk);
      this.lastEditAt.set(`${target.chatId}:${msgId}`, now);
      if (isFinal && chunks.length > 1) {
        for (const extra of chunks.slice(1)) {
          await this.sendText(target, extra);
        }
      }
      return msgId;
    }

    try {
      await this.apiCall('editMessageText', {
        chat_id: target.chatId,
        message_id: Number(target.messageId),
        text: firstChunk,
      });
      this.lastEditAt.set(key, now);
    } catch {
      // Telegram rejects editMessageText when content is unchanged; safely ignore.
    }

    if (isFinal && chunks.length > 1) {
      for (const extra of chunks.slice(1)) {
        await this.sendText(target, extra);
      }
    }

    return target.messageId;
  }

  async sendApprovalPrompt(
    target: { chatId: string; topicId?: string },
    approval: ApprovalRequest,
  ): Promise<void> {
    const payload: Record<string, unknown> = {
      chat_id: target.chatId,
      text: [
        `⚠️ Antigravity 请求权限审批 [${approval.riskLevel.toUpperCase()}]`,
        `工具：${approval.toolName}`,
        `操作：${approval.commandOrTarget}`,
        `原因：${approval.reason}`,
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ 允许执行', callback_data: `approve:${approval.id}` },
            { text: '❌ 拒绝', callback_data: `deny:${approval.id}` },
          ],
        ],
      },
    };
    if (target.topicId) {
      payload.message_thread_id = Number(target.topicId);
    }
    const sent = await this.apiCall<{ message_id: number }>('sendMessage', payload);
    this.approvalMessageMap.set(approval.id, { chatId: target.chatId, messageId: sent.message_id });
  }

  async markApprovalResolved(
    _target: { chatId: string; topicId?: string },
    approval: ApprovalRequest,
  ): Promise<void> {
    const ref = this.approvalMessageMap.get(approval.id);
    if (!ref) return;
    this.approvalMessageMap.delete(approval.id);

    const statusLabel = approval.status === 'approved' ? '✅ 已允许' : '❌ 已拒绝';
    const by = approval.resolvedBy === 'vscode' ? 'VS Code 端' : 'Telegram 端';
    try {
      await this.apiCall('editMessageText', {
        chat_id: ref.chatId,
        message_id: ref.messageId,
        text: `${statusLabel}（由 ${by} 确认）\n工具：${approval.toolName}\n操作：${approval.commandOrTarget}`,
      });
    } catch {
      // Ignore if message was deleted or unmodified.
    }
  }
}

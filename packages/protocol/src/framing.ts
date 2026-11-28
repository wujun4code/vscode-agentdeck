import {
  PROTOCOL_VERSION,
  type JsonRpcMessage,
  type JsonRpcNotification,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from './types';

export function encodeRpcFrame(message: JsonRpcMessage): string {
  return `${JSON.stringify(message)}\n`;
}

export class NdjsonFrameDecoder {
  private buffer = '';

  push(chunk: string): { messages: JsonRpcMessage[]; errors: string[] } {
    this.buffer += chunk;
    const messages: JsonRpcMessage[] = [];
    const errors: string[] = [];

    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const rawLine = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);

      if (rawLine.length > 0) {
        try {
          const parsed = JSON.parse(rawLine) as JsonRpcMessage;
          if (parsed && parsed.jsonrpc === '2.0') {
            messages.push(parsed);
          } else {
            errors.push(`Invalid JSON-RPC version in frame: ${rawLine.slice(0, 80)}`);
          }
        } catch (err) {
          errors.push(`Malformed JSON frame: ${(err as Error).message}`);
        }
      }

      newlineIndex = this.buffer.indexOf('\n');
    }

    return { messages, errors };
  }

  hasPendingBuffer(): boolean {
    return this.buffer.trim().length > 0;
  }

  reset(): void {
    this.buffer = '';
  }
}

export function createRpcRequest(
  id: string | number,
  method: string,
  params?: Record<string, unknown>,
): JsonRpcRequest {
  return params ? { jsonrpc: '2.0', id, method, params } : { jsonrpc: '2.0', id, method };
}

export function createRpcNotification(
  method: string,
  params?: Record<string, unknown>,
): JsonRpcNotification {
  return params ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', method };
}

export function createRpcSuccess(id: string | number, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

export function createRpcError(
  id: string | number,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

export function isProtocolCompatible(clientVersion: string, daemonVersion = PROTOCOL_VERSION): boolean {
  const [cMajor, cMinor] = clientVersion.split('.').map(Number);
  const [dMajor, dMinor] = daemonVersion.split('.').map(Number);
  if (Number.isNaN(cMajor) || Number.isNaN(dMajor)) {
    return false;
  }
  return cMajor === dMajor && cMinor === dMinor;
}

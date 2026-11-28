import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NdjsonFrameDecoder,
  createRpcError,
  createRpcNotification,
  createRpcRequest,
  createRpcSuccess,
  encodeRpcFrame,
  isProtocolCompatible,
} from './framing';
import { PROTOCOL_VERSION } from './types';

test('NdjsonFrameDecoder handles split chunks and batched frames', () => {
  const decoder = new NdjsonFrameDecoder();
  const req = createRpcRequest(1, 'handshake', { protocolVersion: PROTOCOL_VERSION });
  const notif = createRpcNotification('session.event', { sessionId: 's1' });
  const wire = encodeRpcFrame(req) + encodeRpcFrame(notif);

  const partA = wire.slice(0, 18);
  const partB = wire.slice(18);

  const first = decoder.push(partA);
  assert.equal(first.messages.length, 0);
  assert.equal(first.errors.length, 0);
  assert.equal(decoder.hasPendingBuffer(), true);

  const second = decoder.push(partB);
  assert.equal(second.errors.length, 0);
  assert.equal(second.messages.length, 2);
  assert.deepEqual(second.messages[0], req);
  assert.deepEqual(second.messages[1], notif);
  assert.equal(decoder.hasPendingBuffer(), false);
});

test('NdjsonFrameDecoder reports malformed JSON without breaking subsequent frames', () => {
  const decoder = new NdjsonFrameDecoder();
  const ok = createRpcSuccess(42, { ok: true });
  const err = createRpcError(43, -32600, 'Invalid Request');

  const result = decoder.push(`{broken-json\n${encodeRpcFrame(ok)}${encodeRpcFrame(err)}`);
  assert.equal(result.errors.length, 1);
  assert.equal(result.messages.length, 2);
  assert.deepEqual(result.messages[0], ok);
  assert.deepEqual(result.messages[1], err);
});

test('isProtocolCompatible prevents major/minor split-brain between extension and daemon', () => {
  assert.equal(isProtocolCompatible('1.0.0', '1.0.2'), true);
  assert.equal(isProtocolCompatible('1.1.0', '1.0.0'), false);
  assert.equal(isProtocolCompatible('2.0.0', '1.0.0'), false);
  assert.equal(isProtocolCompatible('invalid', '1.0.0'), false);
});

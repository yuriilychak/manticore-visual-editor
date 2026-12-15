import { expect, test } from '@jest/globals';

import { decodeWorkerResult, encodeWorkerResult } from '../worker-protocol';

test('encodes success as a little-endian index with no message', () => {
  const response = encodeWorkerResult(0x1234);
  expect(response).toEqual(Uint8Array.of(0x34, 0x12));
  expect(decodeWorkerResult(response)).toEqual({ error: '', index: 0x1234 });
});

test('encodes an error index and UTF-8 message', () => {
  const response = encodeWorkerResult(0xffff, 'Шрифт недоступний');
  expect(response.subarray(0, 2)).toEqual(Uint8Array.of(0xff, 0xff));
  expect(decodeWorkerResult(response)).toEqual({ error: 'Шрифт недоступний', index: 0xffff });
});

test('treats an empty message as success', () => {
  expect(decodeWorkerResult(encodeWorkerResult(7, ''))).toEqual({ error: '', index: 7 });
});

test('reports invalid indexes and truncated responses', () => {
  expect(decodeWorkerResult(encodeWorkerResult(0x10000)).error).toBe('Asset worker index is invalid.');
  expect(decodeWorkerResult(Uint8Array.of(0))).toEqual({ error: 'Asset worker response is invalid.', index: -1 });
});

import type { AssetWorkerResult } from './types';
import { INDEX_BYTES, MAX_WORKER_INDEX } from './constants';

export function encodeWorkerResult(index: number, error = ''): Uint8Array<ArrayBuffer> {
  const errorMessage =
    !Number.isInteger(index) || index < 0 || index > MAX_WORKER_INDEX ? 'Asset worker index is invalid.' : error;
  const message = new TextEncoder().encode(errorMessage);
  const bytes = new Uint8Array(INDEX_BYTES + message.length);
  bytes[0] = index & 0xff;
  bytes[1] = index >>> 8;
  bytes.set(message, INDEX_BYTES);
  return bytes;
}

export function decodeWorkerResult(bytes: Uint8Array): AssetWorkerResult {
  return bytes.length < INDEX_BYTES
    ? { error: 'Asset worker response is invalid.', index: -1 }
    : {
        error: new TextDecoder().decode(bytes.subarray(INDEX_BYTES)),
        index: bytes[0] | (bytes[1] << 8)
      };
}

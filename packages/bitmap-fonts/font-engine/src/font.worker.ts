import type { ComposeFont } from '@snowb/export-core/compositor';

import { FontJobs } from './fontJobs';
import type { FontJob } from './types';

const jobs = new FontJobs();

// Each slot has one active job and at most one outstanding compositor batch.
let pending: { resolve: (buffers: Uint8Array[]) => void; reject: (error: Error) => void } | undefined;
const compose: ComposeFont = (operation, requests) =>
  new Promise((resolve, reject) => {
    if (pending) throw new Error('Concurrent compositor batch on one slot');
    pending = { resolve, reject };
    self.postMessage({ compose: operation, requests }, { transfer: requests.map((b) => b.buffer as ArrayBuffer) });
  });

// The pool sends one job at a time. Transfer only newly produced buffers.
self.onmessage = async ({
  data
}: MessageEvent<(FontJob & { native?: boolean }) | { buffers: Uint8Array[] } | { composeError: string }>) => {
  if ('buffers' in data || 'composeError' in data) {
    const batch = pending;
    pending = undefined;
    if ('buffers' in data) batch?.resolve(data.buffers);
    else batch?.reject(new Error(data.composeError));
    return;
  }
  jobs.compose = data.native ? compose : undefined;
  try {
    const result = await jobs.run(data.kind, data.input);
    const transfer: Transferable[] = [];
    if (result && 'pixels' in result) transfer.push(result.pixels.buffer as ArrayBuffer);
    // Composite placements and pixels share the returned CPA1 buffer.
    if (result && 'atlas' in result)
      transfer.push(result.atlas.buffer as ArrayBuffer, result.placementData.buffer as ArrayBuffer);
    if (result && 'binary' in result) transfer.push(result.binary.buffer as ArrayBuffer);
    if (Array.isArray(result)) for (const record of result) transfer.push(record.binary.buffer as ArrayBuffer);
    // A native image preview is a view into the retained binary.
    self.postMessage({ result }, { transfer: [...new Set(transfer)] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};

import { handlers } from './fontJobs';
import type { FontJob } from './types';

// The pool sends one job at a time. Transfer only newly produced buffers.
self.onmessage = async ({ data }: MessageEvent<FontJob>) => {
  try {
    const result = await handlers[data.kind](data.input as never);
    const transfer: Transferable[] = [];
    if (result && 'pixels' in result) transfer.push(result.pixels.buffer as ArrayBuffer);
    // Composite placements and pixels share the returned CPA1 buffer.
    if (result && 'atlas' in result)
      transfer.push(result.atlas.buffer as ArrayBuffer, result.placementData.buffer as ArrayBuffer);
    if (result && 'binary' in result) transfer.push(result.binary.buffer as ArrayBuffer);
    if (Array.isArray(result)) for (const record of result) transfer.push(record.binary.buffer as ArrayBuffer);
    self.postMessage({ result }, { transfer });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};

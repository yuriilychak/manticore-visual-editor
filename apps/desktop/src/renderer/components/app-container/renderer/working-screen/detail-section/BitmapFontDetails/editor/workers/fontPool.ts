import { getCompositorModule } from '@snowb/export-core/compositor-wasm';

import type { JobInput, JobKind, JobResult } from './fontJobs';
import { FontWorkerPool } from './FontWorkerPool';
import { measurements, textRecords } from './glyphReuse';

// Each worker owns a WASM heap and canvas scratch space. Leave a core for the UI.
export const fontWorkerCount = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
let active: FontWorkerPool | undefined;

export function mountFontPool() {
  const pool = new FontWorkerPool(
    fontWorkerCount,
    () => new Worker(new URL('./font.worker.ts', import.meta.url), { type: 'module' }),
    getCompositorModule()
  );
  active = pool;
  return () => {
    if (active === pool) {
      measurements.clear();
      textRecords.clear();
      active = undefined;
    }
    pool.close();
  };
}

export function runFontJob<K extends Exclude<JobKind, 'init'>>(
  kind: K,
  input: JobInput<K>,
  signal?: AbortSignal
): Promise<JobResult<K>> {
  if (!active) return Promise.reject(new Error('Font editor is closed'));
  return active.run(kind, input, signal);
}

export function registerFont(bytes: ArrayBuffer, family: string) {
  if (!active) return Promise.reject(new Error('Font editor is closed'));
  return active.register(bytes, family);
}

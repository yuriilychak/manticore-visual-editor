import { getCompositorModule } from '@snowb/export-core/compositor-wasm';

import { FontWorkerPool } from './FontWorkerPool';

export function createPool(capacity: number) {
  return new FontWorkerPool(
    capacity,
    () => new Worker(new URL('./font.worker.ts', import.meta.url), { type: 'module' }),
    getCompositorModule
  );
}

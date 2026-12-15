import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

import type { AssetWorkerResult, ImportAssetFileTask } from './types';
import { MAX_WORKER_INDEX } from './constants';
import { decodeWorkerResult } from './worker-protocol';

const createAssetWorker = (): Worker => {
  // This package builds the worker into a standalone script before tests and desktop startup.
  return new Worker(require.resolve('@manticore/project/asset-worker'));
};

/** Materialize independent asset directories with a bounded Node worker pool. */
export async function materializeImportAssetFiles(tasks: readonly ImportAssetFileTask[]): Promise<Map<number, string>> {
  if (!tasks.length) return new Map();
  if (tasks.length > MAX_WORKER_INDEX + 1) throw new RangeError('Too many asset import tasks.');

  const results = new Map<number, string>();
  const workerCount = Math.min(tasks.length, Math.max(1, availableParallelism() - 1));
  const workers = Array.from({ length: workerCount }, createAssetWorker);
  let nextTaskIndex = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      let completed = 0;

      const assign = (worker: Worker): void => {
        const index = nextTaskIndex++;
        const task = tasks[index];
        if (task) worker.postMessage({ kind: 'import', task: { ...task, index } });
      };
      const complete = (worker: Worker, result: AssetWorkerResult): void => {
        if (result.index === -1) throw new Error(result.error);
        const task = tasks[result.index];
        if (!task) throw new Error('Asset worker response index is invalid.');
        results.set(task.index, result.error);
        completed += 1;
        if (completed === tasks.length) {
          resolve();
        } else {
          assign(worker);
        }
      };

      for (const worker of workers) {
        worker.on('message', (response: Uint8Array) => {
          try {
            complete(worker, decodeWorkerResult(response));
          } catch (error) {
            reject(error);
          }
        });
        worker.on('error', reject);
        worker.on('exit', (code) => {
          if (code !== 0 && completed < tasks.length)
            reject(new Error(`Asset import worker stopped with code ${code}.`));
        });
        assign(worker);
      }
    });
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
  return results;
}

/** Remove asset directories concurrently before their manifest entries are removed. */
export async function deleteImportAssetFiles(assetPaths: readonly string[]): Promise<void> {
  if (!assetPaths.length) return;
  if (assetPaths.length > MAX_WORKER_INDEX + 1) throw new RangeError('Too many asset deletion tasks.');

  const workerCount = Math.min(assetPaths.length, Math.max(1, availableParallelism() - 1));
  const workers = Array.from({ length: workerCount }, createAssetWorker);
  let nextPathIndex = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      let completed = 0;
      const assign = (worker: Worker): void => {
        const index = nextPathIndex++;
        if (index < assetPaths.length) worker.postMessage({ kind: 'delete', assetPath: assetPaths[index], index });
      };
      const complete = (worker: Worker, result: AssetWorkerResult): void => {
        if (result.error) {
          reject(new Error(result.error));
          return;
        }
        completed += 1;
        if (completed === assetPaths.length) resolve();
        else assign(worker);
      };

      for (const worker of workers) {
        worker.on('message', (response: Uint8Array) => {
          try {
            complete(worker, decodeWorkerResult(response));
          } catch (error) {
            reject(error);
          }
        });
        worker.on('error', reject);
        worker.on('exit', (code) => {
          if (code !== 0 && completed < assetPaths.length)
            reject(new Error(`Asset deletion worker stopped with code ${code}.`));
        });
        assign(worker);
      }
    });
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
}

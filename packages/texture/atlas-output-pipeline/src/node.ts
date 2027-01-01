import { availableParallelism, freemem } from 'node:os';
import { Worker } from 'node:worker_threads';

import {
  type AtlasOutputJob,
  type AtlasOutputMode,
  type AtlasOutputProgress,
  type AtlasOutputStep,
  validateAtlasJobs
} from './index';

type Storage = {
  output?: AtlasOutputMode;
  projectPath: string;
  // Only project storage can issue staging directories. Never accept one over IPC.
  resolveDirectory(job: AtlasOutputJob): string;
};
type Reply = { step: AtlasOutputStep; error?: string };

export class AtlasOutputPipeline {
  constructor(
    readonly workerPath: string,
    readonly storage: Storage
  ) {}

  async exportAtlasImages(
    jobs: readonly AtlasOutputJob[],
    projectPath: string,
    onProgress?: (event: AtlasOutputProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    if (!projectPath || projectPath !== this.storage.projectPath) throw new Error('Project is not open');
    validateAtlasJobs(jobs);
    if (!jobs.length) return;
    const directories = jobs.map((job) => this.storage.resolveDirectory(job));
    const buffers = new Set<ArrayBufferLike>();
    for (const job of jobs) {
      if (buffers.has(job.pixels.buffer)) throw new Error(`Atlas ${job.assetId}/${job.name} validation: shared pixel buffer`);
      buffers.add(job.pixels.buffer);
    }
    const largest = jobs.reduce((size, job) => Math.max(size, job.pixels.byteLength), 0);
    // Reserve space for WASM heaps, block preparation, debug images and encoded output.
    const memoryLimit = Math.floor(freemem() / 2 / (64 * 1024 ** 2 + 12 * largest));
    const count = Math.max(1, Math.min(jobs.length, availableParallelism() - 1, memoryLimit));
    const workers: Worker[] = [];
    let next = 0,
      completed = 0,
      stopped = false;
    let abort: (() => void) | undefined;
    try {
      signal?.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        abort = () => {
          stopped = true;
          reject(signal?.reason);
        };
        signal?.addEventListener('abort', abort);
        for (let i = 0; i < count; i++) {
          const worker = new Worker(this.workerPath);
          workers.push(worker);
          let job: AtlasOutputJob;
          let step: AtlasOutputStep | 'init' = 'init';
          const fail = (error: unknown) => {
            if (stopped) return;
            stopped = true;
            reject(new Error(`Atlas ${job.assetId}/${job.name} ${step}: ${error}`));
          };
          const dispatch = () => {
            if (stopped || next === jobs.length) return;
            const directory = directories[next];
            job = jobs[next++];
            step = 'init';
            try {
              const source = job.pixels;
              const pixels =
                source.buffer instanceof ArrayBuffer && source.byteLength === source.buffer.byteLength
                  ? source
                  : new Uint8Array(source);
              worker.postMessage({ job: { ...job, pixels }, directory, output: this.storage.output }, [pixels.buffer as ArrayBuffer]);
            } catch (error) {
              fail(error);
            }
          };
          worker.on('error', fail);
          worker.on('exit', (code) => fail('Unexpected worker exit ' + code));
          worker.on('message', (reply: Reply) => {
            if (stopped) return;
            step = reply.step;
            if (reply.error) return fail(reply.error);
            if (step === 'complete') completed++;
            try {
              onProgress?.({ assetId: job.assetId, name: job.name, step, completed, total: jobs.length });
            } catch (error) {
              return fail(error);
            }
            if (completed === jobs.length) resolve();
            else if (step === 'complete') dispatch();
          });
          dispatch();
        }
      });
    } finally {
      stopped = true;
      if (abort) signal?.removeEventListener('abort', abort);
      await Promise.all(workers.map((worker) => worker.terminate()));
    }
  }
}

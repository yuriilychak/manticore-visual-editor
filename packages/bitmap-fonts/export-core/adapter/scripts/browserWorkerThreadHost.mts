import { Worker as NodeWorker } from 'node:worker_threads';

/** Browser Worker event facade for running the real adapter workers in Node smoke tests. */
export class BrowserWorkerThread {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  readonly #worker: NodeWorker;
  #isTerminating = false;
  readonly #listeners = new Set<(event: { data?: unknown; message?: string }) => void>();
  readonly #errors = new Set<(event: { data?: unknown; message?: string }) => void>();

  constructor(moduleUrl: URL) {
    this.#worker = new NodeWorker(new URL('./browserWorkerThread.mjs', import.meta.url), {
      workerData: { moduleUrl: moduleUrl.href },
      execArgv: ['--import', 'tsx']
    });
    this.#worker.on('message', (data) => {
      const event = { data };
      this.onmessage?.(event);
      this.#listeners.forEach((listener) => listener(event));
    });
    this.#worker.on('error', (error) => {
      const event = { message: error.message };
      this.onerror?.(event);
      this.#errors.forEach((listener) => listener(event));
    });
    this.#worker.on('exit', (code) => {
      if (code === 0 || this.#isTerminating) return;
      const event = { message: `Worker thread exited with code ${code}` };
      this.onerror?.(event);
      this.#errors.forEach((listener) => listener(event));
    });
  }

  postMessage(data: unknown, transfer?: readonly object[]): void {
    this.#worker.postMessage(data, transfer as Array<ArrayBuffer> | undefined);
  }

  addEventListener(type: string, listener: (event: { data?: unknown; message?: string }) => void): void {
    if (type === 'message') this.#listeners.add(listener);
    if (type === 'error') this.#errors.add(listener);
  }

  removeEventListener(type: string, listener: (event: { data?: unknown; message?: string }) => void): void {
    if (type === 'message') this.#listeners.delete(listener);
    if (type === 'error') this.#errors.delete(listener);
  }

  terminate(): void {
    this.#isTerminating = true;
    void this.#worker.terminate();
  }
}

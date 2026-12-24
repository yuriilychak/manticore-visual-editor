import type { JobInput, JobKind, JobResult } from './fontJobs';

interface Task {
  kind: JobKind;
  input: unknown;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  cancel?: () => void;
}
interface Slot {
  worker: Worker;
  running?: Task;
  queue: Task[];
}
const interactive = (kind: JobKind) => kind === 'preview' || kind === 'previewSource';
const aborted = () => new DOMException('Font work cancelled', 'AbortError');

export class FontWorkerPool {
  private slots: Slot[] = [];
  private failure?: Error;

  constructor(count: number, factory: () => Worker, module: Promise<WebAssembly.Module>) {
    if (!Number.isInteger(count) || count < 1) throw new RangeError('Invalid font worker count');
    try {
      for (let index = 0; index < count; index++) {
        const worker = factory();
        const slot: Slot = { worker, queue: [] };
        this.slots.push(slot);
        worker.onerror = (event) => this.close(new Error(event.message || 'Font worker failed'));
        worker.onmessageerror = () => this.close(new Error('Unreadable font worker result'));
        worker.onmessage = ({ data }) => {
          const task = slot.running;
          if (!task) return;
          slot.running = undefined;
          if (task.cancel) task.signal?.removeEventListener('abort', task.cancel);
          if (data.error !== undefined) {
            const error = new Error(data.error);
            if (task.kind === 'init') this.close(error);
            task.reject(error);
          } else task.resolve(data.result);
          this.pump(slot);
        };
      }
    } catch (error) {
      this.close(error instanceof Error ? error : new Error(String(error)));
    }
    void module
      .then((input) => {
        if (this.failure) return;
        for (const slot of this.slots) {
          slot.queue.unshift({ kind: 'init', input, resolve: () => {}, reject: (error) => this.close(error) });
          this.pump(slot);
        }
      })
      .catch((error: Error) => this.close(error));
  }

  private sources = new WeakMap<ArrayBuffer, Promise<number>>();
  private nextSource = 0;

  register(bytes: ArrayBuffer, family: string) {
    const cached = this.sources.get(bytes);
    if (cached) return cached;
    const id = this.nextSource++;
    const ready = Promise.all(this.slots.map((slot) => this.schedule('register', { bytes, family, id }, slot))).then(
      () => id
    );
    this.sources.set(bytes, ready);
    return ready;
  }

  run<K extends Exclude<JobKind, 'init'>>(kind: K, input: JobInput<K>, signal?: AbortSignal): Promise<JobResult<K>> {
    if (this.failure) return Promise.reject(this.failure);
    if (signal?.aborted) return Promise.reject(aborted());
    const load = (slot: Slot) => slot.queue.length + Number(!!slot.running);
    const slot = interactive(kind) ? this.slots[0] : this.slots.reduce((a, b) => (load(a) <= load(b) ? a : b));
    return this.schedule(kind, input, slot, signal);
  }

  private schedule<K extends JobKind>(
    kind: K,
    input: JobInput<K>,
    slot: Slot,
    signal?: AbortSignal
  ): Promise<JobResult<K>> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const task: Task = { kind, input, resolve: (value) => resolve(value as JobResult<K>), reject, signal };
      if (signal) {
        task.cancel = () => {
          const index = slot.queue.indexOf(task);
          if (index >= 0) slot.queue.splice(index, 1);
          reject(aborted());
        };
        signal.addEventListener('abort', task.cancel, { once: true });
      }
      // Keep preview source/frame order while jumping ahead of queued rebuilds.
      const next = interactive(kind) ? slot.queue.findIndex((item) => !interactive(item.kind)) : -1;
      if (next < 0) slot.queue.push(task);
      else slot.queue.splice(next, 0, task);
      if (this.started) this.pump(slot);
    });
  }

  private started = false;
  private pump(slot: Slot) {
    if (this.failure || slot.running) return;
    if (!slot.queue.length) {
      // Each slot has the same registered sources. Only independent jobs can move.
      for (const other of this.slots) {
        const index = other.queue.findIndex(
          (task) => task.kind !== 'register' && task.kind !== 'init' && !interactive(task.kind)
        );
        if (index < 0) continue;
        slot.queue.push(...other.queue.splice(index, 1));
        break;
      }
      if (!slot.queue.length) return;
    }
    this.started = true;
    const task = slot.queue.shift()!;
    slot.running = task;
    try {
      const message = { kind: task.kind, input: task.input };
      // captureRaster allocates a fresh packed buffer for this single image job.
      if (task.kind === 'image')
        slot.worker.postMessage(message, [(task.input as JobInput<'image'>).source.buffer as ArrayBuffer]);
      else slot.worker.postMessage(message);
    } catch (error) {
      slot.running = undefined;
      if (task.cancel) task.signal?.removeEventListener('abort', task.cancel);
      task.reject(error instanceof Error ? error : new Error(String(error)));
      this.pump(slot);
    }
  }

  close(error: Error = aborted()) {
    if (this.failure) return;
    this.failure = error;
    for (const slot of this.slots) {
      slot.worker.terminate();
      if (slot.running) slot.queue.push(slot.running);
      slot.running = undefined;
      for (const task of slot.queue) {
        if (task.cancel) task.signal?.removeEventListener('abort', task.cancel);
        task.reject(error);
      }
      slot.queue.length = 0;
    }
  }
}

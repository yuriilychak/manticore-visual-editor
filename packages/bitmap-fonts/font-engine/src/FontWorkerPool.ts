import type { JobInput, JobKind, JobResult } from './fontJobs';

interface Task {
  kind: JobKind;
  input: unknown;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  cleanup?: () => void;
}
interface Slot {
  worker: Worker;
  running?: Task;
  registered: number;
  initialized: boolean;
}

export function workerBudget(concurrency?: number) {
  return Math.max(1, (concurrency || 2) - 1);
}

const aborted = () => new DOMException('Font work cancelled', 'AbortError');

/** One FIFO for independent jobs, with a priority lane on slot zero for retained previews. */
export class FontWorkerPool {
  readonly #slots: Slot[] = [];
  readonly #queue: Task[] = [];
  readonly #preview: Task[] = [];
  readonly #sources: JobInput<'register'>[] = [];
  readonly #ids = new WeakMap<ArrayBuffer, Promise<number>>();
  readonly #capacity: number;
  readonly #factory: () => Worker;
  readonly #module: () => Promise<WebAssembly.Module>;
  #compiled?: Promise<WebAssembly.Module>;
  #failure?: Error;

  constructor(capacity: number, factory: () => Worker, module: () => Promise<WebAssembly.Module>) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('Invalid font worker count');
    this.#capacity = capacity;
    this.#factory = factory;
    this.#module = module;
  }

  register(bytes: ArrayBuffer, family: string) {
    if (this.#failure) return Promise.reject(this.#failure);
    const cached = this.#ids.get(bytes);
    if (cached) return cached;
    const id = this.#sources.length;
    this.#sources.push({ bytes, family, id });
    const result = Promise.resolve(id);
    this.#ids.set(bytes, result);
    return result;
  }

  run<K extends Exclude<JobKind, 'init' | 'register'>>(
    kind: K,
    input: JobInput<K>,
    signal?: AbortSignal
  ): Promise<JobResult<K>> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (signal?.aborted) return Promise.reject(aborted());
    const queue = kind === 'preview' || kind === 'previewSource' ? this.#preview : this.#queue;
    return new Promise((resolve, reject) => {
      const task: Task = { kind, input, resolve: (value) => resolve(value as JobResult<K>), reject };
      if (signal) {
        const cancel = () => {
          const index = queue.indexOf(task);
          if (index >= 0) queue.splice(index, 1);
          reject(aborted());
        };
        task.cleanup = () => signal.removeEventListener('abort', cancel);
        signal.addEventListener('abort', cancel, { once: true });
      }
      queue.push(task);
      this.#dispatch();
    });
  }

  #dispatch() {
    if (this.#failure) return;
    for (const slot of this.#slots) this.#pump(slot);
    const pending = this.#slots.filter((s) => !s.initialized || s.running?.kind === 'register').length;
    const wanted =
      this.#queue.length + Number(this.#preview.length > 0 && (!this.#slots.length || !this.#slots[0].initialized));
    try {
      for (let i = pending; i < wanted && this.#slots.length < this.#capacity; i++) this.#start();
    } catch (reason) {
      this.close(reason instanceof Error ? reason : new Error(String(reason)));
    }
  }

  #start() {
    const worker = this.#factory();
    const slot: Slot = { worker, initialized: false, registered: 0 };
    this.#slots.push(slot);
    worker.onerror = (event) => this.close(new Error(event.message || 'Font worker failed'));
    worker.onmessageerror = () => this.close(new Error('Unreadable font worker result'));
    worker.onmessage = ({ data }) => {
      const task = slot.running;
      if (!task) return;
      slot.running = undefined;
      task.cleanup?.();
      if (data.error !== undefined) task.reject(new Error(data.error));
      else task.resolve(data.result);
      this.#dispatch();
    };
    this.#compiled ??= this.#module();
    void this.#compiled
      .then((input) => {
        if (!this.#failure)
          this.#post(slot, {
            kind: 'init',
            input,
            resolve: () => {
              slot.initialized = true;
            },
            reject: (error) => this.close(error)
          });
      })
      .catch((error) => this.close(error));
  }

  #pump(slot: Slot) {
    if (!slot.initialized || slot.running || this.#failure) return;
    const interactive = slot === this.#slots[0] && this.#preview.shift();
    if (interactive) return this.#post(slot, interactive);
    if (!this.#queue.length) return;
    if (slot.registered < this.#sources.length && ['measure', 'text', 'kerning'].includes(this.#queue[0].kind)) {
      this.#post(slot, {
        kind: 'register',
        input: this.#sources[slot.registered],
        resolve: () => {
          slot.registered++;
        },
        reject: (error) => this.close(error)
      });
      return;
    }
    this.#post(slot, this.#queue.shift()!);
  }

  #post(slot: Slot, task: Task) {
    slot.running = task;
    try {
      const message = { kind: task.kind, input: task.input };
      if (task.kind === 'image')
        slot.worker.postMessage(message, [(task.input as JobInput<'image'>).source.buffer as ArrayBuffer]);
      else slot.worker.postMessage(message);
    } catch (reason) {
      slot.running = undefined;
      task.cleanup?.();
      task.reject(reason instanceof Error ? reason : new Error(String(reason)));
      this.#dispatch();
    }
  }

  close(error: Error = aborted()) {
    if (this.#failure) return;
    this.#failure = error;
    const tasks = [...this.#queue, ...this.#preview];
    for (const slot of this.#slots) {
      slot.worker.terminate();
      if (slot.running) tasks.push(slot.running);
      slot.running = undefined;
    }
    this.#queue.length = this.#preview.length = this.#slots.length = this.#sources.length = 0;
    for (const task of tasks) {
      task.cleanup?.();
      task.reject(error);
    }
  }
}

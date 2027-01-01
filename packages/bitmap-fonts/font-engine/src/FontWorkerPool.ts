import { packBakedGlyphLevels, packCompositePage } from '@snowb/export-core/compositor';

import { nativeText } from './nativeText';
import type {
  IFontWorkerPool,
  JobInput,
  JobKind,
  JobResult,
  KerningChunk,
  NativeFonts,
  Slot,
  Task,
  TextChunk
} from './types';

const aborted = () => new DOMException('Font work cancelled', 'AbortError');

/** One FIFO for independent jobs, with a priority lane on slot zero for retained previews. */
export class FontWorkerPool implements IFontWorkerPool {
  readonly #native?: NativeFonts;
  readonly #slots: Slot[] = [];
  readonly #queue: Task[] = [];
  readonly #preview: Task[] = [];
  readonly #sources: JobInput<'register'>[] = [];
  readonly #ids = new WeakMap<ArrayBuffer, Promise<number>>();
  readonly #capacity: number;
  readonly #factory: () => Worker;
  #failure?: Error;

  static create(capacity: number, native?: NativeFonts) {
    return new FontWorkerPool(
      capacity,
      () => new Worker(new URL('./font.worker.ts', import.meta.url), { type: 'module' }),
      native
    );
  }

  constructor(capacity: number, factory: () => Worker, native?: NativeFonts) {
    this.#native = native;
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('Invalid font worker count');
    this.#capacity = capacity;
    this.#factory = factory;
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

  run<K extends Exclude<JobKind, 'register'>>(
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
    const pending = this.#slots.filter((s) => s.running?.kind === 'register').length;
    const wanted = this.#queue.length + Number(this.#preview.length > 0 && !this.#slots.length);
    try {
      for (let i = pending; i < wanted && this.#slots.length < this.#capacity; i++) this.#start();
    } catch (reason) {
      this.close(reason instanceof Error ? reason : new Error(String(reason)));
    }
  }

  #start() {
    const worker = this.#factory();
    const slot: Slot = { worker, registered: 0 };
    this.#slots.push(slot);
    worker.onerror = (event) => this.close(new Error(event.message || 'Font worker failed'));
    worker.onmessageerror = () => this.close(new Error('Unreadable font worker result'));
    worker.onmessage = ({ data }) => {
      const task = slot.running;
      if (!task) return;
      if (data.compose && this.#native) {
        void this.#native.compose(data.compose, data.requests).then(
          (buffers) => {
            if (slot.running === task)
              worker.postMessage(
                { buffers },
                buffers.map((b) => b.buffer as ArrayBuffer)
              );
          },
          (error) => {
            if (slot.running === task) worker.postMessage({ composeError: String(error) });
          }
        );
        return;
      }
      slot.running = undefined;
      task.cleanup?.();
      if (data.error !== undefined) task.reject(new Error(data.error));
      else task.resolve(data.result);
      this.#dispatch();
    };
    this.#pump(slot);
  }

  #pump(slot: Slot) {
    if (slot.running || this.#failure) return;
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

  async #nativeJob(native: NativeFonts, task: Task) {
    if (task.kind === 'baked') return packBakedGlyphLevels(task.input as JobInput<'baked'>, native.compose);
    if (task.kind === 'composite') return packCompositePage(task.input as JobInput<'composite'>, 0, native.compose);
    const { id, text, size, variationSettings, start, end } = task.input as KerningChunk;
    const pairs = await native.pairs({ font: id, text, size, axes: variationSettings, start, end });
    return { pairs };
  }

  async #post(slot: Slot, task: Task) {
    slot.running = task;
    try {
      if (this.#native && (task.kind === 'kerning' || task.kind === 'baked' || task.kind === 'composite')) {
        const result = await this.#nativeJob(this.#native, task);
        if (this.#failure) return;
        slot.running = undefined;
        task.cleanup?.();
        task.resolve(result);
        this.#dispatch();
        return;
      }
      let input = task.input;
      if (this.#native && (task.kind === 'measure' || task.kind === 'text')) {
        const chunk = input as TextChunk;
        const { font, letters, start, end } = chunk;
        if (font.fonts.length && task.kind === 'text') {
          const { missing, merge } = await nativeText(this.#native, chunk);
          if (this.#failure) return;
          if (!missing.length) {
            slot.running = undefined;
            task.cleanup?.();
            task.resolve(merge());
            this.#dispatch();
            return;
          }
          const resolve = task.resolve;
          task.resolve = (result) => resolve(merge(result as JobResult<'text'>));
          input = { ...chunk, letters: missing, start: 0, end: missing.length, font: { ...font, fonts: [] } };
        } else if (font.fonts.length) {
          const native = await this.#native.raster({
            fonts: font.fonts.map(({ id }) => id),
            letters: letters.slice(start, end),
            size: font.size,
            sharp: font.sharp,
            axes: font.variationSettings
          });
          if (this.#failure) return;
          input = { ...chunk, native, font: { ...font, fonts: [] } };
        }
      }
      const message = { kind: task.kind, input, ...(this.#native ? { native: true } : {}) };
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

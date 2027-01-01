import type { NativeSpriteJob, NativeStep } from '@manticore/project';
import type { AtlasImage, AtlasLayout } from 'atlas-packer';
import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

type Pending = {
  iteration?: (iteration: number) => void;
  progress?: (step: NativeStep) => void;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  line: string;
  timer?: ReturnType<typeof setTimeout>;
  cleanup: () => void;
};

export class NativeTools {
  readonly #executable: string;
  readonly #pending = new Map<number, Pending>();
  #child?: ChildProcessByStdio<Writable, Readable, null>;
  #nextId = 0;
  #active?: number;

  constructor(executable: string) {
    this.#executable = executable;
  }

  #start() {
    const child = spawn(this.#executable, ['serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.#child = child;
    const fail = (error: Error) => {
      if (this.#child === child) this.stop(error);
    };
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.once('close', (code) => fail(new Error(`Native tools exited (${code})`)));
    const lines = createInterface({ input: child.stdout });
    lines.on('error', fail);
    lines.on('line', (line) => {
      if (this.#child !== child) return;
      try {
        const reply = JSON.parse(line);
        const job = reply.id === this.#active ? this.#pending.get(reply.id) : undefined;
        if (job?.iteration && /^[1-8]$/.test(reply.step)) {
          job.iteration(Number(reply.step));
          return;
        }
        if (job?.progress && ['colorMargins', 'png', 'webp'].includes(reply.step)) {
          job.progress(reply.step);
          return;
        }
        if (!job || (!('result' in reply) && typeof reply.error !== 'string')) throw new Error();
        this.#pending.delete(reply.id);
        this.#active = undefined;
        job.cleanup();
        if (typeof reply.error === 'string') job.reject(new Error(reply.error));
        else job.resolve(reply.result);
        this.#dispatch();
      } catch {
        fail(new Error('Invalid native tools response'));
      }
    });
    return child;
  }

  async packQuad(images: readonly AtlasImage[], signal?: AbortSignal): Promise<AtlasLayout | null> {
    if (!Array.isArray(images) || images.length > 32768) throw new Error('Invalid rectangle list');
    const rectangles = images.map(({ id, width, height }) => {
      if (![id, width, height].every((n) => Number.isSafeInteger(n) && n >= 0))
        throw new Error('Invalid atlas rectangle');
      return { id, width, height };
    });
    return this.#request({ command: 'pack_quad', images: rectangles }, signal) as Promise<AtlasLayout | null>;
  }

  async packPolygons(side: number, polygons: number[][], iteration: (n: number) => void, signal?: AbortSignal) {
    if (
      !Number.isInteger(side) ||
      side < 32 ||
      side > 4096 ||
      side & (side - 1) ||
      !Array.isArray(polygons) ||
      polygons.length > 256 ||
      polygons.some(
        (p) => !Array.isArray(p) || p.length < 6 || p.length > 512 || p.length % 2 || !p.every(Number.isSafeInteger)
      ) ||
      polygons.reduce((sum, p) => sum + p.length, 0) > 16384
    )
      throw new Error('Invalid polygon request');
    return this.#request({ command: 'pack_polygons', side, polygons }, signal, undefined, iteration);
  }

  async renderSprites(
    job: NativeSpriteJob,
    progress: (step: NativeStep) => void,
    signal?: AbortSignal
  ): Promise<boolean> {
    const result = await this.#request({ command: 'render_sprites', job }, signal, progress);
    if (typeof result !== 'boolean') throw new Error('Invalid native render response');
    return result;
  }

  async #request(
    request: object,
    signal?: AbortSignal,
    progress?: Pending['progress'],
    iteration?: Pending['iteration']
  ): Promise<unknown> {
    signal?.throwIfAborted();
    if (this.#pending.size >= 8) throw new Error('Native tools queue is full');
    const id = ++this.#nextId;
    const line = JSON.stringify({ id, ...request }) + '\n';
    return new Promise((resolve, reject) => {
      const abort = () => this.#cancel(id, new Error('Atlas generation cancelled'));
      const job: Pending = {
        resolve,
        reject,
        line,
        progress,
        iteration,
        cleanup: () => {
          clearTimeout(job.timer);
          signal?.removeEventListener('abort', abort);
        }
      };
      this.#pending.set(id, job);
      signal?.addEventListener('abort', abort);
      this.#dispatch();
    });
  }

  // Rust processes lines sequentially. Keep the queue here so killing a busy
  // encoder never discards another window's requests.
  #dispatch() {
    if (this.#active !== undefined) return;
    const next = this.#pending.entries().next().value;
    if (!next) return;
    const [id, job] = next;
    this.#active = id;
    job.timer = setTimeout(() => this.#cancel(id, new Error('Native atlas operation timed out')), 120000);
    try {
      (this.#child ?? this.#start()).stdin.write(job.line);
    } catch (error) {
      this.stop(error as Error);
    }
  }

  #cancel(id: number, error: Error) {
    const job = this.#pending.get(id);
    if (!job) return;
    this.#pending.delete(id);
    job.cleanup();
    const child = this.#child;
    if (this.#active !== id || !child) return job.reject(error);
    this.#child = undefined;
    // Wait for all file handles to close before project storage removes staging.
    child.once('close', () => {
      job.reject(error);
      if (this.#active === id) {
        this.#active = undefined;
        this.#dispatch();
      }
    });
    child.kill();
  }

  stop(error = new Error('Native tools stopped')) {
    this.#child?.kill();
    this.#child = undefined;
    this.#active = undefined;
    for (const job of this.#pending.values()) {
      job.cleanup();
      job.reject(error);
    }
    this.#pending.clear();
  }
}

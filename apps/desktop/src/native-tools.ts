import type { ImportAssetFileTask, NativeSpriteJob, NativeStep } from '@manticore/project';
import {
  createQuadPolygonSettings,
  type ImagePreparation,
  type PreparedImage,
  type ProjectImageCrop,
  serializeProjectImagePolygonSettings
} from '@manticore/project/image-polygon-settings';
import type { AtlasOutputJob } from 'atlas-output-pipeline';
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
  payload?: Uint8Array;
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

  async prepareImage(
    path: string,
    format: string,
    { alphaThreshold, generatePolygons, maxPointCount, minimalDistance }: ImagePreparation
  ) {
    const job = { path, format, alphaThreshold, generatePolygons, maxPointCount, minimalDistance };
    return this.#request({ command: 'prepare_image', job }) as Promise<PreparedImage | null>;
  }

  async inspectImages(paths: string[]) {
    type Inspection = {
      width: number;
      height: number;
      crop: ProjectImageCrop;
      cropHasTransparency: boolean;
      preview: number[];
    };
    const images = (await this.#request({ command: 'inspect_images', paths })) as (Inspection | null)[];
    if (images.length !== paths.length) throw new Error('Invalid image inspection response');
    return images.map((image, index) => {
      if (!image) return null;
      const { width, height, crop, cropHasTransparency, preview } = image;
      const format = paths[index].split('.').pop()!.toLowerCase().replace(/^jpg$/, 'jpeg');
      const settings = createQuadPolygonSettings(
        {
          crop,
          cropHasTransparency,
          alphaThreshold: 1,
          maxPointCount: 256,
          minimalDistance: 8,
          polygonsApplied: false
        },
        { format, width, height }
      );
      return {
        content: Uint8Array.from(preview).buffer,
        polygonSettings: serializeProjectImagePolygonSettings(settings)
      };
    });
  }

  async importImages(tasks: readonly ImportAssetFileTask[]) {
    const errors = new Map<number, string>();
    for (let i = 0; i < tasks.length; i += 64) {
      const batch = tasks.slice(i, i + 64);
      try {
        const result = (await this.#request({
          command: 'import_images',
          tasks: batch.map(({ assetPath, filePath, imageSettings }) => ({
            assetPath,
            filePath,
            imageSettings: Array.from(imageSettings!)
          }))
        })) as (string | null)[];
        if (result.length !== batch.length) throw new Error('Invalid image import response');
        result.forEach((error, index) => {
          if (error) errors.set(batch[index].index, error);
        });
      } catch (error) {
        for (const task of batch) errors.set(task.index, String(error));
      }
    }
    return errors;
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

  async encodePage(
    base: string,
    { width, height, pixels, sprites }: AtlasOutputJob,
    progress: (step: NativeStep) => void,
    signal?: AbortSignal
  ) {
    if (width > 16383 || height > 16383 || width * height > 64 * 1024 * 1024 || pixels.length !== width * height * 4)
      throw new Error('Invalid atlas page dimensions');
    const result = await this.#request(
      {
        command: 'encode_page',
        base,
        width,
        height,
        margins: sprites?.map(({ x, y, width, height }) => [x, y, width, height])
      },
      signal,
      progress,
      undefined,
      pixels
    );
    if (result !== true) throw new Error('Invalid native page export response');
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
    iteration?: Pending['iteration'],
    payload?: Uint8Array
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
        payload,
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
      const { stdin } = this.#child ?? this.#start();
      stdin.write(job.line);
      // The header determines the exact payload length. No pixel arrays in JSON.
      if (job.payload) stdin.write(job.payload);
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

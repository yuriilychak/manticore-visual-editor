import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { availableParallelism, freemem } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

import type { AtlasOutputJob, AtlasOutputProgress } from '../../texture/atlas-output-pipeline/src/index';
import type { NativeSpriteJob, NativeStep } from './atlas-output';
import {
  createQuadPolygonSettings,
  type ImagePreparation,
  type PreparedImage,
  type ProjectImageCrop,
  serializeProjectImagePolygonSettings
} from './image-polygon-settings';
import type { ImportAssetFileTask } from './import-asset-file-pool/types';
import type { AtlasAlgorithm, AtlasImage, AtlasLayout, DecodeSpriteCrop } from './types';

type Pending = {
  decode?: DecodeSpriteCrop;
  iteration?: (iteration: number) => void;
  progress?: (step: NativeStep, page: number) => void;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  line: string;
  payload?: readonly Uint8Array[];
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
        if (job?.decode && reply.decode) {
          const { width, height } = reply.decode;
          const id = reply.id;
          void job
            .decode(reply.decode)
            .then((bytes) => {
              // A cancelled decode must never write into the next job's input.
              if (this.#child !== child || this.#pending.get(id) !== job) return;
              if (!(bytes instanceof Uint8Array) || bytes.length !== 1 + width * height * 4 || bytes[0] > 7)
                throw new Error('Invalid sprite crop response');
              child.stdin.write(bytes);
            })
            .catch((error) => this.#cancel(id, error instanceof Error ? error : new Error(String(error))));
          return;
        }
        if (job && /^[0-8]$/.test(reply.step)) {
          job.iteration?.(Number(reply.step));
          return;
        }
        if (job?.progress && ['colorMargins', 'png', 'webp'].includes(reply.step)) {
          job.progress(reply.step, reply.page ?? 0);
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
    const results = [];
    for (let start = 0; start < paths.length; start += 16) {
      results.push(...(await this.#inspectBatch(paths.slice(start, start + 16))));
    }
    return results;
  }

  async #inspectBatch(paths: string[]) {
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

  async packAtlas(
    images: readonly AtlasImage[],
    algorithm: AtlasAlgorithm = 'auto',
    iteration?: (step: number) => void,
    signal?: AbortSignal
  ): Promise<AtlasLayout | null> {
    if (!Array.isArray(images) || images.length > 32768) throw new Error('Invalid atlas images');
    let pieces = 0;
    const inputs = images.map(({ id, width, height, originX = 0, originY = 0, polygons }: AtlasImage) => {
      if (![id, width, height].every((n) => Number.isSafeInteger(n) && n >= 0))
        throw new Error('Invalid atlas rectangle');
      pieces += polygons?.length ?? 1;
      if (
        pieces > 32768 ||
        ![originX, originY].every(Number.isSafeInteger) ||
        (polygons !== undefined &&
          (!Array.isArray(polygons) ||
            polygons.some(
              (p) =>
                !Array.isArray(p) || p.length < 6 || p.length > 512 || p.length % 2 || !p.every(Number.isSafeInteger)
            )))
      )
        throw new Error('Invalid polygon request');
      return { id, width, height, originX, originY, polygons };
    });
    return this.#request(
      { command: 'pack_atlas', images: inputs, algorithm },
      signal,
      undefined,
      iteration
    ) as Promise<AtlasLayout | null>;
  }

  async encodePages(
    directory: string,
    jobs: readonly AtlasOutputJob[],
    report: (progress: AtlasOutputProgress) => void,
    signal?: AbortSignal
  ) {
    for (const { width, height, pixels } of jobs) {
      if (
        ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 16383) ||
        pixels.length !== width * height * 4
      )
        throw new Error('Invalid atlas page dimensions');
    }
    const capacity = Math.max(1, Math.min(4, availableParallelism() - 1));
    // Reserve headroom for PNG, WebP and decoded comparison buffers.
    const budget = Math.min(64 * 1024 ** 2, Math.floor(freemem() / 24));
    let completed = 0;
    for (let start = 0; start < jobs.length;) {
      const first = jobs[start];
      let bytes = first.pixels.byteLength;
      let end = start + 1;
      while (
        first.marginsApplied &&
        end < jobs.length &&
        end - start < capacity &&
        jobs[end].marginsApplied &&
        bytes + jobs[end].pixels.byteLength <= budget
      ) {
        bytes += jobs[end++].pixels.byteLength;
      }
      const batch = jobs.slice(start, end);
      const pages = batch.map(({ name, width, height }) => ({ base: path.join(directory, name), width, height }));
      const command =
        batch.length > 1
          ? { command: 'encode_fonts', pages }
          : {
              command: 'encode_page',
              ...pages[0],
              margins: first.sprites?.map(({ x, y, width, height }) => [x, y, width, height])
            };
      const result = await this.#request(
        command,
        signal,
        (step, index) => {
          const { assetId, name } = batch[index];
          const event = { assetId, name, total: jobs.length };
          report({ ...event, step, completed });
          if (step === 'webp') report({ ...event, step: 'complete', completed: ++completed });
        },
        undefined,
        batch.map(({ pixels }) => pixels)
      );
      if (result !== true || completed !== end) throw new Error('Invalid native page export response');
      start = end;
    }
  }

  async renderSprites(
    job: NativeSpriteJob,
    progress: (step: NativeStep) => void,
    signal?: AbortSignal,
    decode?: DecodeSpriteCrop
  ): Promise<boolean> {
    const result = await this.#request(
      { command: 'render_sprites', job: { ...job, can_decode: !!decode } },
      signal,
      progress,
      undefined,
      undefined,
      decode
    );
    if (typeof result !== 'boolean') throw new Error('Invalid native render response');
    return result;
  }

  async #request(
    request: object,
    signal?: AbortSignal,
    progress?: Pending['progress'],
    iteration?: Pending['iteration'],
    payload?: readonly Uint8Array[],
    decode?: DecodeSpriteCrop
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
        decode,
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
      for (const pixels of job.payload ?? []) stdin.write(pixels);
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

import path from 'node:path';

import type { IpcMain, WebContents } from 'electron';

import {
  type AtlasOutputJob,
  type AtlasOutputProgress,
  validateAtlasJobs
} from '../../texture/atlas-output-pipeline/src/index';
import { AtlasOutputPipeline } from '../../texture/atlas-output-pipeline/src/node';
import type { AtlasMetadata } from './atlas/metadata';
import type { ImagePreparation, PreparedImage, ProjectImageCrop, ProjectImageSource } from './image-polygon-settings';
import {
  type BitmapFontGeneratedFile,
  loadProjectImageMetadata,
  saveProjectBitmapFontGeneration,
  saveProjectTextureAtlas
} from './project';
import type { ProjectTextureAtlasQuad } from './types';

export type AtlasExport =
  | { kind: 'font'; id: number; version: number; files: BitmapFontGeneratedFile[]; jobs: AtlasOutputJob[] }
  | {
      kind: 'sprite';
      id: number;
      quad: ProjectTextureAtlasQuad;
      inputVersions?: Record<number, string>;
      jobs: AtlasOutputJob[];
    };

type EncodeFont = (
  base: string,
  job: AtlasOutputJob,
  progress: (step: NativeStep) => void,
  signal?: AbortSignal
) => Promise<void>;

export async function exportProjectAtlas(
  projectPath: string,
  request: AtlasExport,
  workerPath: string,
  report: (progress: AtlasOutputProgress) => void,
  signal?: AbortSignal,
  encodeFont?: EncodeFont
) {
  const { id, jobs } = request;
  validateAtlasJobs(jobs);
  if (!jobs.length || jobs.some((job) => job.assetId !== id)) throw new Error('Invalid atlas asset');
  const write = (directory: string) =>
    new AtlasOutputPipeline(workerPath, {
      projectPath,
      output: request.kind,
      resolveDirectory: () => directory
    }).exportAtlasImages(jobs, projectPath, report, signal);
  if (request.kind === 'font') {
    if (
      jobs.length > 65 ||
      jobs.length !== request.files.length ||
      jobs.some(
        (job) =>
          job.subfolder !== 'generated' ||
          !job.marginsApplied ||
          job.includeCompressedPreviews ||
          !request.files.some((file) => file.name === job.name + '.mbf')
      )
    )
      throw new Error('Invalid bitmap font pages');
    const writeFont = async (directory: string) => {
      if (!encodeFont || jobs.some(({ width, height }) => width * height > 64 * 1024 * 1024)) return write(directory);
      for (const [index, job] of jobs.entries()) {
        const event = { assetId: id, name: job.name, total: jobs.length };
        await encodeFont(
          path.join(directory, job.name),
          job,
          (step) => report({ ...event, step, completed: index }),
          signal
        );
        report({ ...event, step: 'complete', completed: index + 1 });
      }
    };
    return saveProjectBitmapFontGeneration(projectPath, id, request.version, request.files, writeFont);
  }
  const [job] = jobs;
  if (
    request.kind !== 'sprite' ||
    jobs.length !== 1 ||
    job.name !== 'atlas' ||
    job.subfolder !== undefined ||
    job.includeCompressedPreviews ||
    job.marginsApplied ||
    job.width !== request.quad.width ||
    job.height !== request.quad.height
  )
    throw new Error('Invalid sprite atlas page');
  return saveProjectTextureAtlas(projectPath, id, write, request.quad, request.inputVersions, signal);
}

export type NativeSpriteJob = {
  metadata: AtlasMetadata;
  assets: string;
  stage: string;
  side: number;
  sprites: Array<{
    id: number;
    x: number;
    y: number;
    rotation: number;
    points?: number[];
    crop: ProjectImageCrop;
    source: ProjectImageSource;
  }>;
};

export type NativeExport = {
  kind: 'native-sprite';
  id: number;
  quad: ProjectTextureAtlasQuad;
  inputVersions: Record<number, string>;
};
export type NativeStep = 'colorMargins' | 'png' | 'webp';
type RenderSprites = (
  job: NativeSpriteJob,
  progress: (step: NativeStep) => void,
  signal?: AbortSignal
) => Promise<boolean>;

async function exportNativeSprite(
  projectPath: string,
  request: NativeExport,
  report: (event: AtlasOutputProgress) => void,
  render?: RenderSprites,
  signal?: AbortSignal
) {
  const { id, quad, inputVersions } = request;
  if (!render || !inputVersions || !quad.items.length || quad.items.length > 32768)
    throw new Error('Invalid native sprite request');
  // An unsupported source must unwind staging before the renderer retries with WebCodecs.
  const unsupported = new Error('Unsupported native sprite source');
  try {
    await saveProjectTextureAtlas(
      projectPath,
      id,
      async (stage, settings, metadata) => {
        const sprites = quad.items.map(({ id, x, y, rotated, rotation, polygonIndex }) => {
          const image = settings.get(id);
          if (
            !image ||
            image.transparentPadding ||
            !['png', 'webp', 'jpeg', 'jpg', 'bmp'].includes(image.source.format)
          )
            throw unsupported;
          const polygon = polygonIndex === undefined ? undefined : image.polygons[polygonIndex];
          if (polygonIndex !== undefined && !polygon) throw new Error('Unknown polygon');
          const points = polygon && Array.from(polygon.points, (value) => value - image.offset);
          return { id, x, y, rotation: rotation ?? (rotated ? 90 : 0), points, crop: image.crop, source: image.source };
        });
        const assets = path.join(projectPath, 'src', 'assets');
        const rendered = await render(
          { metadata, assets, stage, side: quad.width, sprites },
          (step) => report({ assetId: id, name: 'atlas', step, completed: 0, total: 1 }),
          signal
        );
        if (!rendered) throw unsupported;
        return 'metadata-written' as const;
      },
      quad,
      inputVersions,
      signal
    );
    return true;
  } catch (error) {
    if (error === unsupported) return false;
    throw error;
  }
}

const ACTIVE_JOBS = new WeakMap<WebContents, Map<string, AbortController>>();

export async function withAtlasJob<T>(
  sender: WebContents,
  jobId: string | undefined,
  run: (signal?: AbortSignal) => Promise<T>
): Promise<T> {
  if (jobId === undefined) return run();
  const jobs = ACTIVE_JOBS.get(sender) ?? new Map<string, AbortController>();
  if (typeof jobId !== 'string' || !jobId || jobs.has(jobId)) throw new Error('Invalid atlas job');
  ACTIVE_JOBS.set(sender, jobs);
  const controller = new AbortController();
  const abort = () => controller.abort(new Error('Atlas generation cancelled'));
  jobs.set(jobId, controller);
  sender.once('destroyed', abort);
  try {
    return await run(controller.signal);
  } finally {
    sender.removeListener('destroyed', abort);
    jobs.delete(jobId);
  }
}

export function registerAtlasOutput(
  ipcMain: IpcMain,
  render?: RenderSprites,
  encodeFont?: EncodeFont,
  prepareImage?: (source: string, format: string, options: ImagePreparation) => Promise<PreparedImage | null>
) {
  const workerPath = path
    .join(__dirname, 'atlas-worker.mjs')
    .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const opened = new WeakMap<WebContents, string>();
  if (prepareImage)
    ipcMain.handle(
      'project:prepare-image',
      async ({ sender }, projectPath: string, id: number, options: ImagePreparation) => {
        if (!projectPath || opened.get(sender) !== projectPath || !Number.isInteger(id) || id < 1 || id > 65535)
          throw new Error('Invalid image project or ID');
        const { format } = await loadProjectImageMetadata(projectPath, id);
        const source = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'), 'source');
        return prepareImage(source, format, options);
      }
    );
  // One batch at a time across windows so concurrent exports share the machine budget.
  let pending = Promise.resolve();
  ipcMain.handle('atlas:cancel', ({ sender }, jobId: string) => {
    ACTIVE_JOBS.get(sender)?.get(jobId)?.abort(new Error('Atlas generation cancelled'));
  });
  ipcMain.handle(
    'project:export-atlas',
    ({ sender }, projectPath: string, request: AtlasExport | NativeExport, token: string, jobId?: string) =>
      withAtlasJob(sender, jobId, (signal) => {
        // A job still waiting for another window must be able to return immediately.
        // Once started, await cleanup before telling the renderer it has stopped.
        let onAbort: (() => void) | undefined;
        const cancelled =
          signal &&
          new Promise<never>((_, reject) => {
            onAbort = () => reject(signal.reason);
            signal.addEventListener('abort', onAbort, { once: true });
          });
        const run = pending.then(async () => {
          if (onAbort) signal?.removeEventListener('abort', onAbort);
          signal?.throwIfAborted();
          if (sender.isDestroyed() || !projectPath || opened.get(sender) !== projectPath)
            throw new Error('Atlas project is not open in this window');
          const report = (progress: AtlasOutputProgress) => {
            if (!sender.isDestroyed()) sender.send('project:atlas-progress', token, progress);
          };
          if (request.kind === 'native-sprite') {
            const events: AtlasOutputProgress[] = [];
            const rendered = await exportNativeSprite(
              projectPath,
              request,
              (event) => {
                events.push(event);
                report(event);
              },
              render,
              signal
            );
            return { rendered, events };
          }
          return exportProjectAtlas(projectPath, request, workerPath, report, signal, encodeFont);
        });
        pending = run.then(
          () => undefined,
          () => undefined
        );
        return cancelled ? Promise.race([run, cancelled]) : run;
      })
  );
  return (sender: WebContents, projectPath: string) => opened.set(sender, projectPath);
}

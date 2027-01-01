import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { IpcMain, IpcMainEvent, WebContents } from 'electron';

import {
  type AtlasOutputJob,
  type AtlasOutputProgress,
  validateAtlasJobs
} from '../../texture/atlas-output-pipeline/src/index';
import type { AtlasMetadata } from './atlas/metadata';
import type { ImagePreparation, ProjectImageCrop, ProjectImageSource } from './image-polygon-settings';
import type { NativeTools } from './native-tools';
import {
  type BitmapFontGeneratedFile,
  loadProjectImageMetadata,
  saveProjectBitmapFontGeneration,
  saveProjectTextureAtlas
} from './project';
import type { DecodeSpriteCrop, ProjectTextureAtlasQuad } from './types';

export type AtlasExport =
  | { kind: 'font'; id: number; version: number; files: BitmapFontGeneratedFile[]; jobs: AtlasOutputJob[] }
  | {
      kind: 'sprite';
      id: number;
      quad: ProjectTextureAtlasQuad;
      inputVersions?: Record<number, string>;
      jobs: AtlasOutputJob[];
    };

export async function exportProjectAtlas(
  projectPath: string,
  request: AtlasExport,
  encodePages: NativeTools['encodePages'],
  report: (progress: AtlasOutputProgress) => void,
  signal?: AbortSignal
) {
  const { id, jobs } = request;
  validateAtlasJobs(jobs);
  if (!jobs.length || jobs.some((job) => job.assetId !== id)) throw new Error('Invalid atlas asset');
  const write = (directory: string) => encodePages(directory, jobs, report, signal);
  if (request.kind === 'font') {
    if (
      jobs.length > 65 ||
      jobs.length !== request.files.length ||
      jobs.some(
        (job) =>
          job.subfolder !== 'generated' ||
          job.includeCompressedPreviews ||
          !request.files.some((file) => file.name === job.name + '.mbf')
      )
    )
      throw new Error('Invalid bitmap font pages');
    return saveProjectBitmapFontGeneration(projectPath, id, request.version, request.files, write);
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
  browser?: boolean;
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
    check_border: boolean;
  }>;
};

export type NativeExport = {
  kind: 'native-sprite';
  browser?: boolean;
  canDecode?: boolean;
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
  render: RenderSprites,
  alphaCrops: NativeTools['alphaCrops'],
  signal?: AbortSignal
) {
  const { id, quad, inputVersions } = request;
  if (!inputVersions || !quad.items.length || quad.items.length > 32768)
    throw new Error('Invalid native sprite request');
  return saveProjectTextureAtlas(
    projectPath,
    id,
    async (stage, settings, metadata) => {
      const sprites = quad.items.map(({ id, x, y, rotated, rotation, polygonIndex }) => {
        const image = settings.get(id);
        if (!image) throw new Error('Unknown atlas image');
        const polygon = polygonIndex === undefined ? undefined : image.polygons[polygonIndex];
        if (polygonIndex !== undefined && !polygon) throw new Error('Unknown polygon');
        const points = polygon && Array.from(polygon.points, (value) => value - image.offset);
        return {
          id,
          x,
          y,
          rotation: rotation ?? (rotated ? 90 : 0),
          points,
          crop: image.crop,
          source: image.source,
          check_border: image.transparentPadding && !image.polygonsApplied
        };
      });
      const assets = path.join(projectPath, 'src', 'assets');
      const rendered = await render(
        { metadata, assets, stage, side: quad.width, sprites, browser: request.browser },
        (step) => report({ assetId: id, name: 'atlas', step, completed: 0, total: 1 }),
        signal
      );
      if (!rendered) throw new Error('Sprite decoder unavailable');
      return 'native-validated' as const;
    },
    quad,
    inputVersions,
    signal,
    alphaCrops
  );
}

// A native render asks for at most one browser-decoded crop at a time.
// Scope replies to the window and request so cancellation cannot mix jobs.
let nextCrop = 0;
function cropBridge(ipc: IpcMain, sender: WebContents, token: string) {
  let cleanup: (() => void) | undefined;
  const decode: DecodeSpriteCrop = (crop) =>
    new Promise((resolve, reject) => {
      const sequence = ++nextCrop;
      const receive = (event: IpcMainEvent, id: number, data: Uint8Array | string) => {
        if (event.sender !== sender || sequence !== id) return;
        cleanup?.();
        if (typeof data === 'string') reject(new Error(data));
        else resolve(data);
      };
      cleanup = () => {
        ipc.removeListener('project:decoded-crop', receive);
        cleanup = undefined;
      };
      ipc.on('project:decoded-crop', receive);
      sender.send('project:decode-crop', token, sequence, crop);
    });
  return { decode, close: () => cleanup?.() };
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

export function registerAtlasOutput(ipcMain: IpcMain, tools: NativeTools) {
  ipcMain.handle('atlas:pack', ({ sender }, images, algorithm, token, jobId) =>
    withAtlasJob(sender, jobId, (signal) =>
      tools.packAtlas(
        images,
        algorithm,
        (iteration) => {
          if (!sender.isDestroyed()) sender.send('atlas:packing-progress', token, iteration);
        },
        signal
      )
    )
  );
  ipcMain.handle('project:load-import-images', async (_event, filePaths: string[]) => {
    const prepared = await tools.inspectImages(filePaths);
    return Promise.all(
      filePaths.map(async (filePath, index) => {
        const extension = path.extname(filePath).toLocaleLowerCase();
        const type = {
          '.avif': 'image/avif',
          '.bmp': 'image/bmp',
          '.gif': 'image/gif',
          '.jpeg': 'image/jpeg',
          '.jpg': 'image/jpeg',
          '.png': 'image/png',
          '.svg': 'image/svg+xml',
          '.webp': 'image/webp'
        }[extension];
        if (!type) throw new Error('Image type is not supported.');

        const image = prepared[index];
        if (image) return { ...image, name: path.basename(filePath), path: filePath, type };
        const content = await readFile(filePath);
        return {
          content: content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength),
          name: path.basename(filePath),
          path: filePath,
          type
        };
      })
    );
  });
  const opened = new WeakMap<WebContents, string>();
  ipcMain.handle(
    'project:prepare-image',
    async ({ sender }, projectPath: string, id: number, options: ImagePreparation) => {
      if (!projectPath || opened.get(sender) !== projectPath || !Number.isInteger(id) || id < 1 || id > 65535)
        throw new Error('Invalid image project or ID');
      const { format } = await loadProjectImageMetadata(projectPath, id);
      const source = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'), 'source');
      return tools.prepareImage(source, format, options);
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
          const events: AtlasOutputProgress[] = [];
          const report = (progress: AtlasOutputProgress) => {
            events.push(progress);
            if (!sender.isDestroyed()) sender.send('project:atlas-progress', token, progress);
          };
          if (request.kind === 'native-sprite') {
            const bridge = request.canDecode ? cropBridge(ipcMain, sender, token) : undefined;
            try {
              await exportNativeSprite(
                projectPath,
                request,
                report,
                (job, report, signal) => tools.renderSprites(job, report, signal, bridge?.decode),
                (images, signal) => tools.alphaCrops(images, signal),
                signal
              );
              return { rendered: true, events };
            } finally {
              bridge?.close();
            }
          }
          const rendered = await exportProjectAtlas(projectPath, request, tools.encodePages.bind(tools), report, signal);
          return { rendered, events };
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

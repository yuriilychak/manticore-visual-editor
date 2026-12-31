import path from 'node:path';

import type { IpcMain, WebContents } from 'electron';

import {
  type AtlasOutputJob,
  type AtlasOutputProgress,
  validateAtlasJobs
} from '../../texture/atlas-output-pipeline/src/index';
import { AtlasOutputPipeline } from '../../texture/atlas-output-pipeline/src/node';
import { type BitmapFontGeneratedFile, saveProjectBitmapFontGeneration, saveProjectTextureAtlas } from './project';
import type { ProjectTextureAtlasQuad } from './types';

export type AtlasExport =
  | { kind: 'font'; id: number; version: number; files: BitmapFontGeneratedFile[]; jobs: AtlasOutputJob[] }
  | { kind: 'sprite'; id: number; quad: ProjectTextureAtlasQuad; inputVersions?: Record<number, string>; jobs: AtlasOutputJob[] };

export async function exportProjectAtlas(
  projectPath: string,
  request: AtlasExport,
  workerPath: string,
  report: (progress: AtlasOutputProgress) => void
) {
  const { id, jobs } = request;
  validateAtlasJobs(jobs);
  if (!jobs.length || jobs.some((job) => job.assetId !== id)) throw new Error('Invalid atlas asset');
  const write = (directory: string) =>
    new AtlasOutputPipeline(workerPath, {
      projectPath,
      output: request.kind === 'sprite' ? 'sprite-png' : 'variants',
      resolveDirectory: () => directory
    }).exportAtlasImages(jobs, projectPath, report);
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
  return saveProjectTextureAtlas(projectPath, id, write, request.quad, request.inputVersions);
}

export function registerAtlasOutput(ipcMain: IpcMain) {
  const workerPath = path
    .join(__dirname, 'atlas-worker.mjs')
    .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const opened = new WeakMap<WebContents, string>();
  // One batch at a time across windows so concurrent exports share the machine budget.
  let pending = Promise.resolve();
  ipcMain.handle('project:export-atlas', ({ sender }, projectPath: string, request: AtlasExport, token: string) => {
    const run = pending.then(() => {
      if (sender.isDestroyed() || !projectPath || opened.get(sender) !== projectPath)
        throw new Error('Atlas project is not open in this window');
      return exportProjectAtlas(projectPath, request, workerPath, (progress) => {
        if (!sender.isDestroyed()) sender.send('project:atlas-progress', token, progress);
      });
    });
    pending = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  });
  return (sender: WebContents, projectPath: string) => opened.set(sender, projectPath);
}

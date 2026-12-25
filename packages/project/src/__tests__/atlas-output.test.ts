import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, expect, test } from '@jest/globals';

import { exportProjectAtlas } from '../atlas-output';
import {
  createProject,
  createProjectBitmapFont,
  createProjectTextureAtlas,
  loadProjectTextureAtlas,
  saveProjectBitmapFontData,
  saveProjectBitmapFontGeneration
} from '../project';

const worker = path.resolve(__dirname, '../../../texture/atlas-output-pipeline/dist/worker.mjs');
let root: string;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});
async function open() {
  root = await mkdtemp(path.join(tmpdir(), 'project-output-'));
  const project = path.join(root, 'example');
  await createProject(project, 'example');
  return project;
}

test('font workers stage main and side pages with MBFs and preserve a prior generation on failure or stale version', async () => {
  const project = await open();
  const { id } = await createProjectBitmapFont(project, 2, 'Test');
  await saveProjectBitmapFontData(project, id, new Uint8Array([1]));
  const files = ['font.mbf', 'font-1.mbf'].map((name) => ({ name, data: new Uint8Array([7]) }));
  const jobs = ['font', 'font-1'].map((name) => ({
    name,
    assetId: id,
    subfolder: 'generated',
    marginsApplied: true as const,
    width: 8,
    height: 8,
    pixels: new Uint8Array(256)
  }));
  await exportProjectAtlas(project, { kind: 'font', id, version: 1, files, jobs }, worker, () => {});
  const asset = path.join(project, 'src/assets', String(id).padStart(5, '0'));
  const generated = path.join(asset, 'generated');
  expect(await readdir(generated)).toHaveLength(8);
  const old = await readFile(path.join(generated, 'font.png'));
  await expect(
    saveProjectBitmapFontGeneration(project, id, 1, files, async (stage) => {
      await writeFile(path.join(stage, 'font.png'), new Uint8Array([2]));
      throw new Error('failed page');
    })
  ).rejects.toThrow('failed page');
  await expect(
    saveProjectBitmapFontGeneration(project, id, 1, files, async (stage) => {
      for (const file of await readdir(generated))
        if (!file.endsWith('.mbf')) await writeFile(path.join(stage, file), new Uint8Array([2]));
      await saveProjectBitmapFontData(project, id, new Uint8Array([2]));
    })
  ).rejects.toThrow('changed during generation');
  expect(await readFile(path.join(generated, 'font.png'))).toEqual(old);
  expect((await readdir(asset)).filter((name) => name.startsWith('.generated'))).toEqual([]);
});

test('sprite metadata and all five outputs commit together and roll back on invalid layout', async () => {
  const project = await open();
  const { id } = await createProjectTextureAtlas(project, 2, 'Test');
  const quad = { width: 8, height: 8, items: [], outdated: false };
  const job = {
    name: 'atlas',
    assetId: id,
    marginsApplied: false as const,
    sprites: [],
    includeCompressedPreviews: true,
    width: 8,
    height: 8
  };
  const jobs = [{ ...job, pixels: new Uint8Array(256) }];
  await exportProjectAtlas(project, { kind: 'sprite', id, quad, jobs }, worker, () => {});
  const old = await loadProjectTextureAtlas(project, id);
  const files = await readdir(path.join(project, 'src/assets', String(id).padStart(5, '0')));
  expect(files).toEqual(
    expect.arrayContaining(['atlas.png', 'atlas.etc2', 'atlas.dxt5', 'atlas.etc2.png', 'atlas.dxt5.png', 'quad.json'])
  );
  const invalid = { ...quad, items: [{ id: 99, rotated: false, x: 2, y: 2 }] };
  await expect(
    exportProjectAtlas(
      project,
      { kind: 'sprite', id, quad: invalid, jobs: [{ ...job, pixels: new Uint8Array(256).fill(255) }] },
      worker,
      () => {}
    )
  ).rejects.toThrow('layout is invalid');
  expect(await loadProjectTextureAtlas(project, id)).toEqual(old);
});

test('only the window that opened a project may export into it', async () => {
  const { registerAtlasOutput } = await import('../atlas-output');
  let handle!: (event: { sender: unknown }, path: string, request: unknown, token: string) => Promise<unknown>;
  const track = registerAtlasOutput({
    handle(_channel: string, callback: typeof handle) {
      handle = callback;
    }
  } as never);
  const sender = { isDestroyed: () => false };
  track(sender as never, '/open');
  await expect(handle({ sender }, '/other', {}, '1')).rejects.toThrow('not open');
  await expect(handle({ sender: { ...sender } }, '/open', {}, '2')).rejects.toThrow('not open');
  await expect(handle({ sender }, '/open', { jobs: [] }, '3')).rejects.toThrow('Invalid atlas asset');
});

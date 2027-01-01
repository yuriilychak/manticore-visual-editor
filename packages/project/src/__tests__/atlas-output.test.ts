import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';

import { AssetType } from '../asset-type';
import { decodeAtlasMetadata } from '../atlas/metadata';
import { exportProjectAtlas, registerAtlasOutput, withAtlasJob } from '../atlas-output';
import { createQuadPolygonSettings, serializeProjectImagePolygonSettings } from '../image-polygon-settings';
import {
  createProject,
  createProjectBitmapFont,
  createProjectTextureAtlas,
  loadProjectImageMetadata,
  loadProjectTextureAtlas,
  saveProjectBitmapFontData,
  saveProjectBitmapFontGeneration,
  saveProjectImageInfo,
  saveProjectSpritesheets,
  saveProjectTextureAtlas
} from '../project';
import { NativeTools } from '../native-tools';
import { ProjectConfigProxy } from '../project-config-proxy';

const tools = new NativeTools(path.resolve(__dirname, '../../../../native/target/release/manticore-tools'));
const encode = tools.encodePages.bind(tools);
let root: string;
afterEach(async () => {
  tools.stop();
  if (root) await rm(root, { recursive: true, force: true });
});
async function open() {
  root = await mkdtemp(path.join(tmpdir(), 'project-output-'));
  const project = path.join(root, 'example');
  await createProject(project, 'example');
  return project;
}

test('native exports stage main and side pages with MBFs and preserve a prior generation on failure or stale version', async () => {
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
  const events: string[] = [];
  const counts: number[] = [];
  await exportProjectAtlas(project, { kind: 'font', id, version: 1, files, jobs }, encode, (event) => {
    events.push(event.name + '/' + event.step);
    if (event.step === 'complete') counts.push(event.completed);
  });
  expect(counts).toEqual([1, 2]);
  for (const job of jobs) {
    expect(events.filter((entry) => entry.startsWith(job.name + '/'))).toEqual(
      ['png', 'webp', 'complete'].map((step) => job.name + '/' + step)
    );
  }
  const asset = path.join(project, 'src/assets', String(id).padStart(5, '0'));
  const generated = path.join(asset, 'generated');
  expect((await readdir(generated)).sort()).toEqual([
    'font-1.dxt5', 'font-1.etc2', 'font-1.mbf', 'font-1.preview.png', 'font-1.webp', 'font.dxt5', 'font.etc2', 'font.mbf', 'font.preview.png', 'font.webp'
  ]);
  for (const name of ['font', 'font-1']) {
    expect((await readFile(path.join(generated, name + '.webp'))).toString('ascii', 8, 12)).toBe('WEBP');
  }
  const old = await readFile(path.join(generated, 'font.webp'));
  await expect(
    saveProjectBitmapFontGeneration(project, id, 1, files, async (stage) => {
      await writeFile(path.join(stage, 'font.webp'), new Uint8Array([2]));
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
  expect(await readFile(path.join(generated, 'font.webp'))).toEqual(old);
  expect((await readdir(asset)).filter((name) => name.startsWith('.generated'))).toEqual([]);
});

test('sprite metadata, runtime WebP and editor preview commit together and roll back on invalid layout', async () => {
  const project = await open();
  const { id } = await createProjectTextureAtlas(project, 2, 'Test');
  const quad = { width: 32, height: 32, items: [], outdated: false };
  const job = {
    name: 'atlas',
    assetId: id,
    marginsApplied: false as const,
    sprites: [],
    width: 32,
    height: 32
  };
  const jobs = [{ ...job, pixels: new Uint8Array(4096) }];
  await exportProjectAtlas(project, { kind: 'sprite', id, quad, jobs }, encode, () => {});
  const old = await loadProjectTextureAtlas(project, id);
  const dir = path.join(project, 'src/assets', String(id).padStart(5, '0'));
  const files = await readdir(dir);
  expect(files).toEqual(expect.arrayContaining(['atlas.webp', 'atlas.preview.png', 'atlas.mta', 'quad.json']));
  for (const extension of ['etc2','dxt5']) expect(await readFile(path.join(dir,'atlas.'+extension))).toHaveLength(1024);
  expect(files).not.toContain('atlas.png');
  expect((await readFile(path.join(dir, 'atlas.webp'))).toString('ascii', 8, 12)).toBe('WEBP');
  expect(Buffer.from(old.image).toString('ascii', 1, 4)).toBe('PNG');
  expect(old.quad.outdated).toBe(false);
  const invalid = { ...quad, items: [{ id: 99, rotated: false, x: 2, y: 2 }] };
  await expect(
    exportProjectAtlas(
      project,
      { kind: 'sprite', id, quad: invalid, jobs: [{ ...job, pixels: new Uint8Array(4096).fill(255) }] },
      encode,
      () => {}
    )
  ).rejects.toThrow('layout is invalid');
  expect(await loadProjectTextureAtlas(project, id)).toEqual(old);

  const previousMetadata = await readFile(path.join(dir, 'atlas.mta'));
  await expect(saveProjectTextureAtlas(project, id, async (stage) => {
    await writeFile(path.join(stage, 'atlas.mta'), 'wrong format');
    return 'metadata-written' as const;
  }, quad)).rejects.toThrow('Native atlas metadata differs');
  expect(await readFile(path.join(dir, 'atlas.mta'))).toEqual(previousMetadata);
  expect(await loadProjectTextureAtlas(project, id)).toEqual(old);
  expect(await readdir(dir)).toEqual(files);

  // A legacy page can still be displayed. Retire old variants only after successful regeneration.
  await rm(path.join(dir, 'atlas.webp'));
  await writeFile(path.join(dir, 'atlas.png'), Buffer.from(old.image));
  expect((await loadProjectTextureAtlas(project, id)).quad.outdated).toBe(true);
  await rm(path.join(dir, 'atlas.preview.png'));
  await writeFile(path.join(dir, 'atlas.dxt5'), 'legacy');
  expect((await loadProjectTextureAtlas(project, id)).quad.outdated).toBe(true);
  await expect(saveProjectTextureAtlas(project, id, async (stage) => {
    await writeFile(path.join(stage, 'atlas.webp'), 'partial');
  }, quad)).rejects.toThrow();
  expect(await readFile(path.join(dir, 'atlas.dxt5'), 'utf8')).toBe('legacy');
  await exportProjectAtlas(project, { kind: 'sprite', id, quad, jobs: [{ ...job, pixels: new Uint8Array(4096) }] }, encode, () => {});
  expect(await readFile(path.join(dir,'atlas.dxt5'))).toHaveLength(1024);
  expect(await readdir(dir)).not.toContain('atlas.png');
  expect(await loadProjectTextureAtlas(project, id)).toEqual(old);
});

test('only the window that opened a project may export into it', async () => {
  let handle!: (event: { sender: unknown }, path: string, request: unknown, token: string) => Promise<unknown>;
  const track = registerAtlasOutput({
    handle(channel: string, callback: typeof handle) {
      if (channel === 'project:export-atlas') handle = callback;
    }
  } as never, tools);
  const sender = { isDestroyed: () => false };
  track(sender as never, '/open');
  await expect(handle({ sender }, '/other', {}, '1')).rejects.toThrow('not open');
  await expect(handle({ sender: { ...sender } }, '/open', {}, '2')).rejects.toThrow('not open');
  await expect(handle({ sender }, '/open', { jobs: [] }, '3')).rejects.toThrow('Invalid atlas asset');
});

test('real sprite job publishes the cropped animation and visibility changes, and rejects stale inputs', async () => {
  const project = await open();
  const { id } = await createProjectTextureAtlas(project, 2, 'Actors');
  const config = await ProjectConfigProxy.load(project);
  const image = await config.addAsset('Body', 2, AssetType.Image);
  await config.moveContent(image.id, id);
  const dir = (key: number) => path.join(project, 'src/assets', String(key).padStart(5, '0'));
  await mkdir(dir(image.id), { recursive: true });
  const settings = createQuadPolygonSettings(
    {
      alphaThreshold: 0,
      maxPointCount: 32,
      minimalDistance: 1,
      polygonsApplied: false,
      transparentPadding: true,
      crop: { x: 3, y: 7, width: 4, height: 6 },
      slice9: { left: 1, top: 2, right: 1, bottom: 2 }
    },
    { format: 'png', width: 16, height: 16 }
  );
  await writeFile(path.join(dir(image.id), 'polygon-settings'), serializeProjectImagePolygonSettings(settings));
  await writeFile(path.join(dir(image.id), 'source'), new Uint8Array());
  const frames = [{ id: 304, spriteId: image.id, offsetX: -1, offsetY: 2 }];
  const sheets = {
    characters: {
      Hero: {
        id: 301,
        width: 16,
        height: 16,
        skins: { Default: { id: 302, animations: { Idle: { id: 303, fps: 256, frames, offsetX: 2, offsetY: -10 } } } }
      }
    }
  };
  await saveProjectSpritesheets(project, sheets);
  const quad = { width: 32, height: 32, outdated: false, items: [{ id: image.id, x: 2, y: 2, rotated: false }] };
  const version = (await loadProjectImageMetadata(project, image.id)).atlasInputVersion!;
  const generate = (expected = version) =>
    exportProjectAtlas(
      project,
      {
        id,
        kind: 'sprite',
        inputVersions: { [image.id]: expected },
        quad,
        jobs: [
          {
            assetId: id,
            name: 'atlas',
            width: 32,
            height: 32,
            marginsApplied: false,
            sprites: [{ x: 2, y: 2, width: 4, height: 6, scaleFix: false }],
            pixels: new Uint8Array(4096)
          }
        ]
      },
      encode,
      () => {}
    );
  await generate();
  const read = () => readFile(path.join(dir(id), 'atlas.mta'));
  const metadata = decodeAtlasMetadata(await read());
  expect(metadata.sprites[0]).toMatchObject({
    id: image.id,
    x: 1,
    y: 1,
    border: true,
    width: 4,
    height: 6,
    slice9: settings.slice9
  });
  expect(metadata.sprites[0].name).toBeUndefined();
  expect(metadata.characters[0].skins[0].clips[0]).toEqual({
    key: 3,
    name: 'Idle',
    fps: 256,
    frames: [{ spriteId: image.id, x: 4, y: -1 }]
  });
  expect((await ProjectConfigProxy.load(project)).content.find((item) => item.id === id)?.spritesheetKeys).toEqual({
    301: 1,
    302: 2,
    303: 3
  });
  await saveProjectImageInfo(project, image.id, { internal: false, spriteSize: { mode: 'real' } });
  expect((await loadProjectTextureAtlas(project, id)).quad.outdated).toBe(true);
  await generate();
  const previous = await read();
  const controller = new AbortController();
  await expect(saveProjectTextureAtlas(project, id, async (stage) => {
    await writeFile(path.join(stage, 'atlas.webp'), 'cancelled');
    controller.abort();
  }, quad, undefined, controller.signal)).rejects.toThrow(/abort/i);
  expect(await read()).toEqual(previous);
  expect((await readdir(dir(id))).some(name => name.startsWith('.atlas-'))).toBe(false);
  await expect(generate('stale')).rejects.toThrow(/changed while packing/);
  expect(decodeAtlasMetadata(previous).sprites[0].name).toBe('Body');
  await expect(
    saveProjectTextureAtlas(
      project,
      id,
      async () => {
        await saveProjectSpritesheets(project, { characters: {} });
      },
      quad
    )
  ).rejects.toThrow(/changed during generation/);
  expect(await read()).toEqual(previous);
  expect((await loadProjectTextureAtlas(project, id)).quad.outdated).toBe(true);
  await expect(
    saveProjectTextureAtlas(
      project,
      id,
      async (stage) => {
        await writeFile(path.join(stage, 'atlas.webp'), 'partial');
      },
      quad
    )
  ).rejects.toThrow();
  expect(await read()).toEqual(previous);
  expect((await loadProjectTextureAtlas(project, id)).image.byteLength).toBeGreaterThan(7);
});

test('pre-encoded export recovers legacy alpha bounds independently from the polygon envelope', async () => {
  const project = await open();
  const { id } = await createProjectTextureAtlas(project, 2, 'Legacy');
  const config = await ProjectConfigProxy.load(project);
  const image = await config.addAsset('Part', 2, AssetType.Image);
  await config.moveContent(image.id, id);
  const dir = (key: number) => path.join(project, 'src/assets', String(key).padStart(5, '0'));
  await mkdir(dir(image.id), { recursive: true });
  const source = createCanvas(20, 20);
  source.getContext('2d').fillRect(6, 5, 4, 3);
  await writeFile(path.join(dir(image.id), 'source'), source.toBuffer('image/png'));
  const settings = createQuadPolygonSettings(
    {
      alphaThreshold: 1,
      maxPointCount: 32,
      minimalDistance: 2,
      polygonsApplied: true,
      crop: { x: 4, y: 3, width: 10, height: 10 }
    },
    { format: 'png', width: 20, height: 20 }
  );
  await writeFile(path.join(dir(image.id), 'polygon-settings'), serializeProjectImagePolygonSettings(settings));
  const buffer = new ArrayBuffer(4);
  await saveProjectTextureAtlas(
    project,
    id,
    { webp: buffer, preview: buffer },
    {
      width: 32,
      height: 32,
      outdated: false,
      items: [{ id: image.id, polygonIndex: 0, x: 2, y: 2, rotated: false, rotation: 180, localX: 0, localY: 0 }]
    }
  );
  const decoded = decodeAtlasMetadata(await readFile(path.join(dir(id), 'atlas.mta')));
  expect(decoded.sprites[0]).toMatchObject({
    kind: 'pieces',
    width: 4,
    height: 3,
    boxX: 2,
    boxY: 2,
    pieces: [{ rotation: 180, points: [0, 0, 10, 0, 10, 10, 0, 10] }]
  });
});

test('cancellation is scoped to a window and releases its job id', async () => {
  const first = new EventEmitter();
  const second = new EventEmitter();
  let cancel!: (event: { sender: EventEmitter }, id: string) => void;
  registerAtlasOutput({
    handle(channel: string, handler: typeof cancel) {
      if (channel === 'atlas:cancel') cancel = handler;
    }
  } as never, tools);

  const wait = (sender: EventEmitter) =>
    withAtlasJob(sender as never, '1', async (signal) => {
      await new Promise<void>((resolve) => signal!.addEventListener('abort', () => resolve()));
      signal!.throwIfAborted();
    });
  const active = wait(first);
  const other = wait(second);
  cancel({ sender: first }, '1');
  await expect(active).rejects.toThrow('cancelled');
  expect(first.listenerCount('destroyed')).toBe(0);
  expect(second.listenerCount('destroyed')).toBe(1);
  second.emit('destroyed');
  await expect(other).rejects.toThrow('cancelled');
  await expect(withAtlasJob(first as never, '1', async () => 42)).resolves.toBe(42);
});

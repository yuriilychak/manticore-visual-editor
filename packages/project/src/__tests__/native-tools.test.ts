/** @jest-environment node */
import { afterEach, expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { NativeTools } from '../native-tools';

const EXECUTABLE = resolve(__dirname, '../../../../native/target/release/manticore-tools');
const TOOLS = new NativeTools(EXECUTABLE);

afterEach(() => TOOLS.stop());

test('native previews retain the last valid snapshot across failed uploads and frames', async () => {
  // One 1x1 page and one level with no glyphs.
  const directory = Uint8Array.of(
    77,
    65,
    84,
    76,
    1,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
    1,
    0,
    4,
    0,
    0,
    0
  );
  const request = new Uint8Array(48);
  request.set([80, 82, 86, 49]);
  const view = new DataView(request.buffer);
  view.setUint32(8, 1, true);
  view.setUint32(12, 1, true);
  view.setFloat64(16, 1, true);
  const frame = () => TOOLS.composeFont('preview', [request]);
  await expect(frame()).rejects.toThrow('Missing font preview snapshot');
  await TOOLS.composeFont('previewSource', [directory, new Uint8Array(4)]);
  await expect(frame()).resolves.toEqual([new Uint8Array(4)]);
  await expect(TOOLS.composeFont('previewSource', [directory, Uint8Array.of(10)])).rejects.toThrow();
  await expect(TOOLS.composeFont('preview', [request.slice(0, 8)])).rejects.toThrow();
  await expect(frame()).resolves.toEqual([new Uint8Array(4)]);
});

test('binary compositor replies preserve framing across split pixels and rejected batches', async () => {
  const request = new Uint8Array(12 + 257 * 257 * 4);
  new DataView(request.buffer).setFloat64(0, 1, true);
  request.set([1, 1, 1, 1], 8);
  for (let i = 12; i < request.length; i += 4) request.set([10, 13, 0, 255], i);
  const [pixels] = await TOOLS.composeFont('scale', [request]);
  expect(Buffer.from(pixels).equals(request.subarray(8))).toBe(true);
  await expect(TOOLS.composeFont('glyph', [Uint8Array.of(10), new Uint8Array(4096).fill(10)])).rejects.toThrow();
  const range = new Uint8Array(new Float64Array([16, 8, 16]).buffer);
  await expect(TOOLS.composeFont('mips', [range])).resolves.toEqual([Uint8Array.of(8, 16)]);
  await expect(TOOLS.packAtlas([])).resolves.toBeNull();
});

test('font workers normalize sliced assets, share sources and preserve mask order', async () => {
  const worker = TOOLS.createFontWorker();
  try {
    const source = await readFile(
      resolve(__dirname, '../import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf')
    );
    const bytes = Buffer.concat([Buffer.of(1), source, Buffer.of(2)]).subarray(1, -1);
    await expect(worker.openFont(bytes.subarray(0, 3))).rejects.toThrow();
    const face = await worker.openFont(bytes);
    expect(face).toMatchObject({ nativeId: 0, family: 'Noto Sans Lycian Regular' });
    expect(await worker.openFont(source)).toEqual(face);
    const glyphs = await worker.rasterGlyphs({
      fonts: [0],
      letters: ['𐊀', ' ', '⭐'],
      size: 24,
      sharp: 0,
      masks: false,
      outline: false
    });
    expect(glyphs[0]?.width).toBeGreaterThan(0);
    expect(glyphs[0]).not.toHaveProperty('alpha');
    expect(glyphs[1]).toMatchObject({ letter: ' ', width: 0 });
    expect(glyphs[2]).toBeNull();
    await expect(worker.fontPairs({ font: 0, text: '𐊀𐊁', start: 0, end: 3, size: 24 })).rejects.toThrow();
    await expect(worker.fontPairs({ font: 0, text: '𐊀𐊁', start: 0, end: 2, size: 24 })).resolves.toEqual([]);
  } finally {
    worker.stop();
  }
});

test('native quad layouts respect padding, rotation and size limits across concurrent requests', async () => {
  const cases = [
    [],
    [{ id: 42, width: 1, height: 1 }],
    [
      { id: 2, width: 28, height: 12 },
      { id: 9, width: 12, height: 28 }
    ],
    [{ id: 3, width: 4092, height: 4092 }],
    [{ id: 4, width: 4093, height: 1 }],
    Array.from({ length: 300 }, (_, id) => ({ id, width: 12 + ((id * 37) % 76), height: 12 + ((id * 53) % 76) }))
  ];
  const layouts = await Promise.all(cases.map((images) => TOOLS.packAtlas(images)));
  expect(layouts.map((layout) => layout?.width ?? null)).toEqual([null, 32, 32, 4096, null, 1024]);
  const large = layouts[5]!;
  expect(large).toEqual(await TOOLS.packAtlas(cases[5]));
  expect(large.items).toHaveLength(300);
  const occupied = new Uint8Array(large.width * large.height);
  for (const { id, x, y, rotated } of large.items) {
    const image = cases[5][id];
    const width = (rotated ? image.height : image.width) + 4;
    const height = (rotated ? image.width : image.height) + 4;
    expect(x).toBeGreaterThanOrEqual(2);
    expect(y).toBeGreaterThanOrEqual(2);
    expect(x - 2 + width).toBeLessThanOrEqual(large.width);
    expect(y - 2 + height).toBeLessThanOrEqual(large.height);
    for (let row = y - 2; row < y - 2 + height; row++) {
      const start = row * large.width + x - 2;
      if (occupied.subarray(start, start + width).includes(1)) throw new Error('Overlapping sprites');
      occupied.fill(1, start, start + width);
    }
  }
  expect(layouts[2]?.items[1].rotated).toBe(true);
});

test('native polygon generations report progress and restore source indices', async () => {
  const steps: number[] = [];
  const result = await TOOLS.packAtlas(
    [
      {
        id: 17,
        width: 26,
        height: 16,
        polygons: [
          [2, 2, 10, 2, 2, 10],
          [12, 2, 26, 2, 26, 16, 12, 16]
        ]
      }
    ],
    'auto',
    (n) => steps.push(n)
  );
  expect(steps).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(result?.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 17, polygonIndex: 0, localX: 2, localY: 2 }),
      expect.objectContaining({ id: 17, polygonIndex: 1, localX: 12, localY: 2 })
    ])
  );
  await expect(TOOLS.packAtlas([{ id: 1, width: 4, height: 4, polygons: [[1, 2, 3]] }])).rejects.toThrow(
    'Invalid polygon'
  );
});

test('auto recognizes a full cropped quad and explicit polygon mode preserves the piece', async () => {
  const images = [
    { id: 7, width: 8, height: 8, originX: 10, originY: 20, polygons: [[10, 20, 18, 20, 18, 28, 10, 28]] }
  ];
  const auto = await TOOLS.packAtlas(images);
  expect(auto).toEqual(await TOOLS.packAtlas(images, 'maxrects'));
  expect(auto?.items[0]).not.toHaveProperty('polygonIndex');
  const polygon = await TOOLS.packAtlas(images, 'polygon');
  expect(polygon?.items[0]).toMatchObject({ id: 7, polygonIndex: 0, localX: 0, localY: 0 });
});

test('rejects invalid dimensions and handles a missing executable', async () => {
  await expect(TOOLS.packAtlas([{ id: 1, width: -1, height: 5 }])).rejects.toThrow('Invalid atlas rectangle');
  await expect(new NativeTools(EXECUTABLE + '-missing').packAtlas([])).rejects.toThrow('ENOENT');
});

test('shutdown rejects pending jobs and a new session can start', async () => {
  const job = TOOLS.packAtlas([]);
  TOOLS.stop();
  await expect(job).rejects.toThrow('stopped');
  await expect(TOOLS.packAtlas([])).resolves.toBeNull();
});

test('cancelling active and queued work preserves unrelated requests', async () => {
  const active = new AbortController();
  const waiting = new AbortController();
  const first = TOOLS.packAtlas([], 'auto', undefined, active.signal);
  const second = TOOLS.packAtlas([], 'auto', undefined, waiting.signal);
  const last = TOOLS.packAtlas([{ id: 7, width: 12, height: 28 }]);
  const rejected = Promise.all([first, second].map((job) => expect(job).rejects.toThrow('cancelled')));
  waiting.abort();
  active.abort();
  await rejected;
  await expect(last).resolves.toMatchObject({ width: 32, height: 32 });
});

test('large jobs nest outlines in a smaller square and restore source IDs and offsets', async () => {
  const images = Array.from({ length: 257 }, (_, id) => ({
    id: id + 42,
    width: 64,
    height: 64,
    polygons: [[1, 2, 61, 2, 1, 62]]
  }));
  const layout = await TOOLS.packAtlas(images);
  expect(layout?.width).toBe(1024);
  expect(layout?.items).toHaveLength(257);
  expect(new Set(layout!.items.map(({ id }) => id))).toEqual(new Set(images.map(({ id }) => id)));
  for (const item of layout!.items) {
    expect(item).toMatchObject({ polygonIndex: 0, localX: 1, localY: 2 });
  }
  const fallback = await TOOLS.packAtlas(images, 'maxrects');
  expect(fallback?.width).toBe(2048);
  expect(fallback?.items[0]).toMatchObject({ polygonIndex: 0, localX: 1, localY: 2 });
});

test('image inspection splits selections at the native batch boundary', async () => {
  expect(await TOOLS.inspectImages(Array(17).fill('missing.png'))).toEqual(Array(17).fill(null));
});

test('a failed font batch leaves the next request aligned with its header', async () => {
  const directory = await mkdtemp(resolve(tmpdir(), 'font-batch-'));
  try {
    await writeFile(resolve(directory, 'first.preview.png'), 'already exists');
    const jobs = ['first', 'second'].map((name) => ({
      assetId: 1,
      name,
      subfolder: 'generated',
      width: 8,
      height: 8,
      marginsApplied: true as const,
      pixels: new Uint8Array(256).fill(10)
    }));
    await expect(TOOLS.encodePages(directory, jobs, () => {})).rejects.toThrow();
    await expect(TOOLS.packAtlas([{ id: 1, width: 4, height: 4 }])).resolves.toMatchObject({ width: 32 });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('rejects a short decoded crop and restarts before the next atlas', async () => {
  const stage = await mkdtemp(resolve(tmpdir(), 'sprite-crop-'));
  try {
    const job = {
      assets: stage,
      stage,
      side: 32,
      browser: true,
      metadata: { size: 32, sprites: [], characters: [] },
      sprites: [
        {
          id: 7,
          x: 2,
          y: 2,
          rotation: 0,
          check_border: true,
          source: { width: 3, height: 2, format: 'svg' },
          crop: { x: -1, y: 0, width: 3, height: 3 }
        }
      ]
    };
    await expect(
      TOOLS.renderSprites(
        job,
        () => {},
        undefined,
        async (crop) => {
          expect(crop).toEqual({ id: 7, x: 0, y: 0, width: 2, height: 2 });
          return new Uint8Array(16);
        }
      )
    ).rejects.toThrow('Invalid sprite crop response');
    await expect(TOOLS.packAtlas([])).resolves.toBeNull();
    await expect(
      TOOLS.renderSprites(
        job,
        () => {},
        undefined,
        async () => new Uint8Array(17)
      )
    ).resolves.toBe(true);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
});

test('font inspection preserves the source, falls back per file and invalidates changed previews', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'native-font-'));
  const filePath = resolve(dir, 'source.ttf');
  const assetPath = resolve(dir, 'asset');
  const font = await readFile(
    resolve(__dirname, '../import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf')
  );
  try {
    await writeFile(filePath, font);
    const [bad, preview] = await TOOLS.inspectFonts([{ filePath: resolve(dir, 'missing') }, { filePath }]);
    expect(bad.length).toBe(0);
    expect(Buffer.from(preview.subarray(0, 8)).toString('hex')).toBe('89504e470d0a1a0a');
    const [saved] = await TOOLS.inspectFonts([{ filePath, assetPath }]);
    expect([...saved]).toEqual([1]);
    expect(await readFile(resolve(assetPath, 'source'))).toEqual(font);
    expect(await readFile(resolve(assetPath, 'preview.png'))).toEqual(Buffer.from(preview));
    const info = JSON.parse(await readFile(resolve(assetPath, 'font-info.json'), 'utf8'));
    expect(info.familyName).toBe('Noto Sans Lycian');
    expect(info.unicodeBlocks).toContainEqual({ name: 'Lycian', glyphCount: 29 });
    const [duplicate] = await TOOLS.inspectFonts([{ filePath, assetPath }]);
    expect(duplicate.length).toBeGreaterThan(1);
    await writeFile(filePath, Buffer.alloc(font.length));
    expect((await TOOLS.inspectFonts([{ filePath }]))[0].length).toBe(0);
    expect(await readFile(resolve(assetPath, 'source'))).toEqual(font);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('legacy alpha crop scans preserve thresholds and isolate unsupported inputs', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'native-crops-'));
  try {
    const source = resolve(dir, 'source');
    const canvas = createCanvas(8, 4);
    const context = canvas.getContext('2d');
    context.fillStyle = 'rgba(255,255,255,0.5)';
    context.fillRect(1, 1, 5, 2);
    context.fillStyle = '#fff';
    context.fillRect(3, 1, 2, 1);
    await writeFile(source, await canvas.encode('png'));
    const image = { path: source, width: 8, height: 4, threshold: 1, format: 'png' };
    await expect(TOOLS.alphaCrops([image, { ...image, format: 'svg' }, { ...image, threshold: 200 }])).resolves.toEqual(
      [{ x: 1, y: 1, width: 5, height: 2 }, null, { x: 3, y: 1, width: 2, height: 1 }]
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

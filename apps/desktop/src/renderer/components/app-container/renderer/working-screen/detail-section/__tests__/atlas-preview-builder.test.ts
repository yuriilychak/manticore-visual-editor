import { expect, jest, test } from '@jest/globals';
import { DEFAULT_IMAGE_POLYGON_SETTINGS } from '@manticore/project/image-polygon-settings';

import * as asset from '../../../../../../../../../../wasm/atlas-rasterizer-algo.wasm?url';

import { AtlasPreviewBuilder } from '../atlas-preview/atlas-preview-builder';
import { AtlasSurface } from '../atlas-preview/atlas-surface';

function makeFrame(width: number, height: number, pixels: Uint8Array, format = 'RGBA') {
  return {
    format,
    codedWidth: width,
    codedHeight: height,
    displayWidth: width,
    displayHeight: height,
    colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1' },
    close: jest.fn(),
    copyTo: async (target: Uint8Array, { rect }: { rect: { x: number; y: number; width: number; height: number } }) => {
      for (let row = 0; row < rect.height; row++) {
        const start = ((row + rect.y) * width + rect.x) * 4;
        target.set(pixels.subarray(start, start + rect.width * 4), row * rect.width * 4);
      }
    }
  } as unknown as VideoFrame;
}

jest.mock(
  'atlas-packer',
  () => ({
    packAtlasImagesWithPolygons: async () => ({
      width: 32,
      height: 32,
      items: [{ id: 7, x: 2, y: 2, localX: 0, localY: 0, rotated: false }]
    })
  }),
  { virtual: true }
);
test.each([true, false])('sprite output submits one raw page with quad and awaits storage (fail=%s)', async (fail) => {
  const frame = makeFrame(4, 4, new Uint8Array(64).fill(255));
  const close = jest.fn();
  Object.defineProperty(globalThis, 'ImageDecoder', {
    value: class {
      close = close;
      decode = async () => ({ image: frame });
    },
    configurable: true
  });
  Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:preview'), configurable: true });
  const saveTextureAtlas = jest.fn<(...args: unknown[]) => Promise<void>>(async () => {
    if (fail) throw new Error('storage failed');
  });
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: {
      loadImageMetadata: async () => ({
        format: 'png',
        atlasInputVersion: '1/2',
        croppedWidth: 4,
        croppedHeight: 4,
        polygonSettings: {
          crop: { x: 0, y: 0, width: 4, height: 4 },
          offset: 0,
          colorMargin: true
        }
      }),
      loadImageSource: async () => new ArrayBuffer(0),
      saveTextureAtlas
    }
  });
  const builder = new AtlasPreviewBuilder({
    atlasIndex: 0,
    atlasId: 42,
    projectPath: '/project',
    imageIds: [7],
    updateProgress: jest.fn()
  });
  if (fail) await expect(builder.build()).rejects.toThrow('storage failed');
  else await builder.build();
  expect(close).toHaveBeenCalledTimes(1);
  expect(frame.close).toHaveBeenCalledTimes(1);
  expect(saveTextureAtlas).toHaveBeenCalledWith(
    '/project',
    42,
    {
      assetId: 42,
      name: 'atlas',
      width: 32,
      height: 32,
      marginsApplied: false,
      pixels: expect.any(Uint8Array),
      sprites: [{ x: 2, y: 2, width: 4, height: 4, scaleFix: true }]
    },
    expect.objectContaining({ width: 32, height: 32 }),
    expect.any(Function),
    { 7: '1/2' },
    expect.any(String)
  );
});

test('WASM clips a concave piece in source coordinates and rotates it clockwise', async () => {
  const pixels = new Uint8Array(8 * 6 * 4);
  for (const y of [2, 3]) pixels.fill(255, (8 * y + 3) * 4, (8 * y + 6) * 4);
  const frame = makeFrame(8, 6, pixels);
  const surface = await AtlasSurface.create(32, 32);
  const settings = {
    ...DEFAULT_IMAGE_POLYGON_SETTINGS,
    crop: { x: 1, y: 1, width: 6, height: 4 },
    offset: 2,
    polygons: [
      {
        points: new Uint16Array([5, 4, 8, 4, 8, 5, 6, 5, 6, 6, 5, 6]),
        triangles: new Uint8Array([0, 1, 3, 1, 2, 3, 0, 3, 5, 3, 4, 5]),
        meshPoints: new Uint16Array(),
        meshTriangles: new Uint8Array()
      }
    ]
  };
  const placement = { id: 7, x: 2, y: 3, localX: 2, localY: 1, rotated: true, polygonIndex: 0, rotation: 90 as const };
  await surface.draw([{ frame, placements: [placement], settings }]);
  const { data, sprites } = surface.finish();
  expect(sprites).toEqual([{ x: 2, y: 3, width: 2, height: 3, scaleFix: false }]);
  const alpha = (x: number, y: number) => data[(32 * y + x) * 4 + 3];
  expect([3, 4, 5].map((y) => [alpha(2, y), alpha(3, y)])).toEqual([
    [255, 255],
    [0, 255],
    [0, 255]
  ]);
  await expect(surface.draw([{ frame, placements: [{ ...placement, x: 31 }], settings }])).rejects.toThrow(
    'exceeds atlas bounds'
  );
});

test('native BGRA preserves faint RGB and clears out-of-frame padding on reused buffers', async () => {
  const surface = await AtlasSurface.create(32, 32);
  const placement = { id: 7, x: 0, y: 0, localX: 0, localY: 0, rotated: false };
  const settings = { ...DEFAULT_IMAGE_POLYGON_SETTINGS, crop: { x: 0, y: 0, width: 7, height: 3 } };
  await surface.draw([{ frame: makeFrame(7, 3, new Uint8Array(84).fill(255)), settings, placements: [placement] }]);
  const frame = makeFrame(
    5,
    1,
    Uint8Array.from([38, 56, 4, 2, 255, 120, 213, 128, 9, 8, 7, 0, 33, 22, 11, 255, 6, 5, 4, 3]),
    'BGRA'
  );
  await surface.draw([
    { frame, settings: { ...settings, crop: { ...settings.crop, x: -1, y: -1 } }, placements: [{ ...placement, y: 3 }] }
  ]);
  const { data } = surface.finish();
  const row = (y: number) => [...data.slice(y * 128, y * 128 + 28)];
  expect(row(3)).toEqual(Array(28).fill(0));
  expect(row(4)).toEqual([
    0, 0, 0, 0, 4, 56, 38, 2, 213, 120, 255, 128, 7, 8, 9, 0, 11, 22, 33, 255, 4, 5, 6, 3, 0, 0, 0, 0
  ]);
  expect(row(5)).toEqual(Array(28).fill(0));
});

test('SVG pixels are restored to straight RGBA before runtime premultiplication', async () => {
  const surface = await AtlasSurface.create(32, 32);
  const frame = makeFrame(1, 1, Uint8Array.of(0, 0, 128, 128), 'BGRA');
  const placement = { id: 7, x: 0, y: 0, localX: 0, localY: 0, rotated: false };
  await surface.draw([
    { frame, premultiplied: true, settings: DEFAULT_IMAGE_POLYGON_SETTINGS, placements: [placement] }
  ]);
  expect([...surface.finish().data.slice(0, 4)]).toEqual([255, 0, 0, 128]);
});

test('development reloads the rasterizer after an incompatible WASM build', async () => {
  const current = Buffer.from(asset.default.split(',')[1], 'base64');
  const stale = Buffer.from(current);
  // Model the older ABI by renaming only the unpack export in this test copy.
  const offset = stale.indexOf('unpack');
  expect(offset).toBeGreaterThan(0);
  stale.write('legacy', offset);
  const url = '/wasm/atlas-rasterizer-algo.wasm';
  const replaced = jest.replaceProperty(asset, 'default', url);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const response = (bytes: Buffer) => ({ ok: true, arrayBuffer: async () => Uint8Array.from(bytes).buffer });
  const fetch = jest
    .fn<(url: string, options: RequestInit) => Promise<ReturnType<typeof response>>>()
    .mockResolvedValueOnce(response(stale))
    .mockResolvedValueOnce(response(current));
  Object.defineProperty(globalThis, 'fetch', { value: fetch, configurable: true });
  try {
    await expect(AtlasSurface.create(32, 32)).rejects.toThrow('Missing WASM export "unpack"');
    const surface = await AtlasSurface.create(32, 32);
    expect(surface.finish().data).toHaveLength(4096);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(url, { cache: 'no-store' });
  } finally {
    replaced.restore();
    if (previous) Object.defineProperty(globalThis, 'fetch', previous);
    else Reflect.deleteProperty(globalThis, 'fetch');
  }
});

test('cancelling during metadata loading stops the batch before packing', async () => {
  const controller = new AbortController();
  const cancelAtlas = jest.fn(async () => {});
  const saveTextureAtlas = jest.fn();
  const loadImageMetadata = jest.fn(async () => {
    controller.abort();
    return {};
  });
  const previous = Object.getOwnPropertyDescriptor(window, 'manticore');
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: { cancelAtlas, loadImageMetadata, loadImageSource: jest.fn(), saveTextureAtlas }
  });
  try {
    const builder = new AtlasPreviewBuilder({
      atlasIndex: 0,
      atlasId: 42,
      imageIds: [1, 2, 3, 4, 5, 6],
      projectPath: '/project',
      updateProgress: jest.fn(),
      signal: controller.signal
    });
    await expect(builder.build()).rejects.toMatchObject({ name: 'AbortError' });
    expect(loadImageMetadata).toHaveBeenCalledTimes(1);
    expect(cancelAtlas).toHaveBeenCalledTimes(1);
    expect(saveTextureAtlas).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(window, 'manticore', previous);
    else Reflect.deleteProperty(window, 'manticore');
  }
});

import { afterEach, expect, jest, test } from '@jest/globals';
import type { ExportProjectData } from '@snowb/export-core';
import { createBasicGlyphBinaries, packBakedGlyphLevels, packBakedGlyphs } from '@snowb/export-core/compositor-wasm';
import { createMultiLevelGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { createGlyphGroup } from '../../../store/legend/glyphGroups';

import { combineMipAtlases } from '../combineMipAtlases';
import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('@snowb/export-core/compositor-wasm', () => ({
  createBasicGlyphBinaries: jest.fn(),
  packBakedGlyphLevels: jest.fn(),
  packBakedGlyphs: jest.fn()
}));
jest.mock('@snowb/export-core/glyph-build-request', () => ({ createMultiLevelGlyphFromSettings: jest.fn() }));
jest.mock('../packGlyphRectangles', () => ({ packGlyphRectangles: jest.fn() }));

const originalOffscreenCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
afterEach(() => {
  if (originalOffscreenCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalOffscreenCanvas);
  else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  jest.clearAllMocks();
});

test('multi-size baked font packs level previews from one glyph binary', async () => {
  const putImageData = jest.fn();
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    value: class {
      constructor(
        readonly width: number,
        readonly height: number
      ) {}
      getContext() {
        return { createImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) }), putImageData };
      }
    }
  });
  const first = { width: 1, height: 1, pixels: new Uint8Array([20, 40, 60, 128]) };
  const second = { width: 2, height: 1, pixels: new Uint8Array([70, 90, 110, 255, 30, 50, 70, 255]) };
  const level = (source: typeof first) =>
    ({
      glyphList: [{ letter: 'A', width: source.width, height: source.height, page: 0, x: 0, y: 0 }],
      layout: { padding: 0 },
      ui: { width: source.width, height: source.height },
      packCanvases: []
    }) as unknown as ExportProjectData;
  jest.mocked(createMultiLevelGlyphFromSettings).mockResolvedValue(new Uint8Array([66]));
  jest.mocked(packBakedGlyphLevels).mockResolvedValue({
    atlas: packGlyphPixels({ width: 16, height: 16, pixels: new Uint8Array(16 * 16 * 4) }),
    placements: [
      { level: 0, glyphId: 65, x: 2, y: 2, xOffset: 0, yOffset: 0, width: 1, height: 1 },
      { level: 1, glyphId: 65, x: 7, y: 2, xOffset: 0, yOffset: 0, width: 2, height: 1 }
    ]
  });
  const result = await combineMipAtlases([level(first), level(second)], [createGlyphGroup('Latin', 'A')], undefined, [
    new Map([['A', first]]),
    new Map([['A', second]])
  ]);
  expect(createMultiLevelGlyphFromSettings).toHaveBeenCalledWith(65, [
    { basic: packGlyphPixels(first) },
    { basic: packGlyphPixels(second) }
  ]);
  expect(packBakedGlyphLevels).toHaveBeenCalledWith([
    { binary: new Uint8Array([66]), level: 0 },
    { binary: new Uint8Array([66]), level: 1 }
  ]);
  expect(packGlyphRectangles).not.toHaveBeenCalled();
  expect(result.levels.map((item) => item.glyphList[0].x)).toEqual([0, 5]);
  expect(putImageData).toHaveBeenCalledTimes(1);
});

test('packs a matched raw image mip binary clipped to glyph bounds', async () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    value: class {
      constructor(
        readonly width: number,
        readonly height: number
      ) {}
      getContext() {
        return { createImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) }), putImageData: jest.fn() };
      }
    }
  });
  const base = { width: 1, height: 1, pixels: new Uint8Array([20, 40, 60, 255]) };
  const mip = { width: 2, height: 1, pixels: new Uint8Array([70, 90, 110, 255, 30, 50, 70, 255]) };
  const level = (source: typeof base) =>
    ({
      glyphList: [{ letter: 'A', width: source.width, height: source.height, page: 0, x: 0, y: 0 }],
      layout: { padding: 0 },
      ui: { width: source.width, height: source.height },
      packCanvases: []
    }) as unknown as ExportProjectData;
  const raw = { pixels: mip.pixels, binary: new Uint8Array([99]), cropX: -3, cropY: 2 };
  jest.mocked(createMultiLevelGlyphFromSettings).mockResolvedValue(new Uint8Array([65]));
  jest.mocked(packBakedGlyphLevels).mockResolvedValue({
    atlas: packGlyphPixels({ width: 16, height: 16, pixels: new Uint8Array(16 * 16 * 4) }),
    placements: [
      { level: 0, glyphId: 65, x: 2, y: 2, xOffset: 0, yOffset: 0, width: 1, height: 1 },
      { level: 1, glyphId: 65, x: 7, y: 2, xOffset: 0, yOffset: 0, width: 2, height: 1 }
    ]
  });
  await combineMipAtlases(
    [level(base), level(mip)],
    [createGlyphGroup('Latin', 'A')],
    undefined,
    [new Map([['A', base]]), new Map([['A', mip]])],
    [new Map(), new Map([['A', raw]])]
  );
  expect(createMultiLevelGlyphFromSettings).toHaveBeenCalledWith(65, [
    { basic: packGlyphPixels(base) },
    { basic: packGlyphPixels(mip) }
  ]);
  expect(packBakedGlyphLevels).toHaveBeenCalledWith([
    { binary: new Uint8Array([65]), level: 0, crop: { x: 0, y: 0, width: 1, height: 1 } },
    { binary: new Uint8Array([99]), level: 1, crop: { x: -3, y: 2, width: 2, height: 1 } }
  ]);
});

test('packs multiple glyphs and size levels on their charset atlas pages', async () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    value: class {
      constructor(
        readonly width: number,
        readonly height: number
      ) {}
      getContext() {
        return { createImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) }), putImageData: jest.fn() };
      }
    }
  });
  const pixel = (red: number) => ({ width: 1, height: 1, pixels: new Uint8Array([red, 0, 0, 255]) });
  const first = new Map([
    ['A', pixel(20)],
    ['Б', pixel(40)]
  ]);
  const second = new Map([
    ['A', pixel(60)],
    ['Б', pixel(80)]
  ]);
  const level = () =>
    ({
      glyphList: ['A', 'Б'].map((letter) => ({ letter, width: 1, height: 1, page: 0, x: 0, y: 0 })),
      layout: { padding: 0 },
      ui: { width: 1, height: 1 },
      packCanvases: []
    }) as unknown as ExportProjectData;
  const groups = [createGlyphGroup('Latin', 'A'), { ...createGlyphGroup('Cyrillic', 'Б'), useOwnAtlas: true }];
  jest
    .mocked(createMultiLevelGlyphFromSettings)
    .mockResolvedValueOnce(new Uint8Array([66]))
    .mockResolvedValueOnce(new Uint8Array([104]));
  const atlas = (glyphId: number, x: number) => ({
    atlas: packGlyphPixels({ width: 16, height: 16, pixels: new Uint8Array(16 * 16 * 4) }),
    placements: [0, 1].map((level) => ({
      level,
      glyphId,
      x: x + level * 4,
      y: 2,
      xOffset: 0,
      yOffset: 0,
      width: 1,
      height: 1
    }))
  });
  jest
    .mocked(packBakedGlyphLevels)
    .mockImplementation(async (entries) => (entries[0].binary[0] === 104 ? atlas(1041, 3) : atlas(65, 2)));
  const rawSideMip = { pixels: second.get('Б')!.pixels, binary: new Uint8Array([99]), cropX: -1, cropY: 0 };
  const result = await combineMipAtlases(
    [level(), level()],
    groups,
    undefined,
    [first, second],
    [new Map(), new Map([['Б', rawSideMip]])]
  );
  expect(result.atlasNames).toEqual(['Latin', 'Cyrillic']);
  expect(result.atlases).toHaveLength(2);
  expect(result.levels.map((item) => item.glyphList.map((glyph) => [glyph.page, glyph.x]))).toEqual([
    [
      [0, 0],
      [1, 1]
    ],
    [
      [0, 4],
      [1, 5]
    ]
  ]);
  expect(packBakedGlyphLevels).toHaveBeenCalledTimes(2);
  expect(createMultiLevelGlyphFromSettings).toHaveBeenCalledTimes(2);
  expect(jest.mocked(packBakedGlyphLevels).mock.calls.map(([entries]) => entries)).toContainEqual([
    { binary: new Uint8Array([104]), level: 0, crop: { x: 0, y: 0, width: 1, height: 1 } },
    { binary: new Uint8Array([99]), level: 1, crop: { x: -1, y: 0, width: 1, height: 1 } }
  ]);
  expect(packGlyphRectangles).not.toHaveBeenCalled();
});

test('single-size baked font packs through glyph binaries and keeps atlas coordinates', async () => {
  const putImageData = jest.fn();
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    value: class {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext() {
        return { createImageData: () => ({ data: new Uint8ClampedArray(8 * 8 * 4) }), putImageData };
      }
    }
  });
  const source = { width: 1, height: 1, pixels: new Uint8Array([20, 40, 60, 128]) };
  const glyph = {
    letter: 'A',
    width: 1,
    height: 1,
    page: 0,
    x: 0,
    y: 0
  };
  const level = {
    glyphList: [glyph],
    layout: { padding: 0 },
    ui: { width: 1, height: 1 },
    packCanvases: []
  } as unknown as ExportProjectData;
  jest.mocked(createBasicGlyphBinaries).mockResolvedValue([new Uint8Array([65])]);
  jest.mocked(packBakedGlyphs).mockResolvedValue({
    atlas: packGlyphPixels({ width: 8, height: 8, pixels: new Uint8Array(8 * 8 * 4) }),
    placements: [{ glyphId: 65, x: 2, y: 2, xOffset: 0, yOffset: 0, width: 1, height: 1 }]
  });
  const result = await combineMipAtlases([level], [createGlyphGroup('Latin', 'A')], undefined, [
    new Map([['A', source]])
  ]);
  expect(createBasicGlyphBinaries).toHaveBeenCalledWith([{ glyphId: 65, raster: packGlyphPixels(source) }]);
  expect(packBakedGlyphs).toHaveBeenCalledWith([new Uint8Array([65])]);
  expect(packGlyphRectangles).not.toHaveBeenCalled();
  expect(result.levels[0].glyphList[0]).toMatchObject({ x: 0, y: 0, page: 0 });
  expect(result.levels[0].layout).toMatchObject({ padding: 2, page: 1, packWidth: 8, packHeight: 8 });
  expect(putImageData).toHaveBeenCalledTimes(1);
});

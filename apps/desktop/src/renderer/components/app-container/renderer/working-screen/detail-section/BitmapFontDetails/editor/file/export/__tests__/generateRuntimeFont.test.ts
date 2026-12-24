import { afterEach, expect, jest, test } from '@jest/globals';
import type { ExportProjectData } from '@snowb/export-core';
import {
  calculateRuntimeGlyphMetrics,
  combineRuntimeKerning,
  encodeAtlasPng,
  writeRuntimeSnapshot
} from '@snowb/export-core/compositor-wasm';
import { getExportProjectData } from 'src/store/legend';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import { createTextureAtlasClusterizer } from 'texture-atlas-clusterizer';
import { createTextureCompressor } from 'texture-compressor';

import { getRuntimeGlyphMetrics } from '../../../../../../../../../../../../../../packages/bitmap-fonts/export-core/scripts/fixtures/runtimeMetrics';

import { pagePlacements } from '../atlasPageCache';
import { buildFontFamily } from '../buildFontFamily';
import { generateRuntimeFont } from '../generateRuntimeFont';
import { clearSharedFontFamily, getSharedFontFamily } from '../sharedFontFamily';

jest.mock('src/store/legend', () => ({ getExportProjectData: jest.fn() }));
jest.mock('@snowb/export-core/compositor-wasm', () => {
  const real = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
    '@snowb/export-core/compositor-wasm'
  );
  return {
    ...real,
    getFontMipSizes: async () => [4, 8],
    calculateRuntimeGlyphMetrics: jest.fn(),
    encodeAtlasPng: jest.fn(),
    combineRuntimeKerning: jest.fn(),
    writeRuntimeSnapshot: jest.fn(real.writeRuntimeSnapshot)
  };
});
jest.mock('src/store/legend/projectStore', () => ({
  projectStore$: { current: { id: { get: jest.fn(() => 1) } }, glyphGroups: { get: jest.fn() } }
}));
jest.mock('src/store/legend/stores/styleStore', () => ({
  styleStore$: { outputFont: { get: jest.fn() }, style: { get: jest.fn(() => ({ font: { fonts: [] } })) } }
}));
jest.mock('texture-atlas-clusterizer', () => ({ createTextureAtlasClusterizer: jest.fn() }), { virtual: true });
jest.mock('texture-compressor', () => ({ createTextureCompressor: jest.fn() }), { virtual: true });
jest.mock('../atlasPageCache', () => ({
  hasFinishedPage: () => false,
  rememberFinishedPage: jest.fn(),
  pagePlacements: jest.fn()
}));
jest.mock('../buildFontFamily', () => ({ buildFontFamily: jest.fn() }));

const originalOffscreenCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
afterEach(() => {
  clearSharedFontFamily();
  if (originalOffscreenCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalOffscreenCanvas);
  else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  jest.clearAllMocks();
});

test('exports main and side binaries and three textures per page across two size levels', async () => {
  class Canvas {
    static readonly drawnSources: unknown[] = [];
    readonly width: number;
    readonly height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
    getContext() {
      return {
        drawImage: jest.fn((source: unknown) => {
          Canvas.drawnSources.push(source);
        }),
        putImageData: jest.fn(),
        createImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) })
      };
    }
    async convertToBlob() {
      return { arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Canvas });
  const glyph = (letter: string, page: number, x: number) => ({
    letter,
    page,
    x,
    y: 0,
    width: 1,
    height: 1,
    fontWidth: 2,
    trimOffsetLeft: 0,
    trimOffsetTop: 0,
    adjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    kerning: {}
  });
  const level = (size: number, shift: number) =>
    ({
      name: 'Test',
      outputFont: { size, lineHeight: size + 2 },
      style: { font: { size, opentype: null, variationSettings: {} } },
      globalAdjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
      glyphList: [glyph('A', 0, shift), glyph('Б', 1, shift)],
      layout: { padding: 2 },
      ui: { width: 8, height: 8 },
      packCanvases: [new Canvas(8, 8), new Canvas(8, 8)]
    }) as unknown as ExportProjectData;
  const levels = [level(4, 0), level(8, 3)];
  const groups = [
    { name: 'Latin', text: 'A', useOwnAtlas: false },
    { name: 'Cyrillic', text: 'Б', useOwnAtlas: true }
  ];
  jest.mocked(getExportProjectData).mockReturnValue(levels[1]);
  jest
    .mocked(projectStore$.glyphGroups.get)
    .mockReturnValue(groups as ReturnType<typeof projectStore$.glyphGroups.get>);
  jest
    .mocked(styleStore$.outputFont.get)
    .mockReturnValue({ size: 8, sizeRange: [4, 8], composit: false } as ReturnType<typeof styleStore$.outputFont.get>);
  const placements = (id: number) =>
    new Uint8Array(new Uint16Array([0, 0, id, 0, 2, 2, 0, 0, 1, 1, 1, 0, id, 0, 5, 2, 0, 0, 1, 1]).buffer);
  for (let i = 0; i < 5; i++)
    jest.mocked(pagePlacements).mockReturnValueOnce(placements(65)).mockReturnValueOnce(placements(1041));
  const atlasPixels = [new Uint8Array(256), new Uint8Array(256)];
  atlasPixels[0].set([111, 57, 128, 1], 4);
  jest
    .mocked(buildFontFamily)
    .mockResolvedValue({ levels, atlases: levels[1].packCanvases, atlasPixels, tints: new Map() } as Awaited<
      ReturnType<typeof buildFontFamily>
    >);
  jest
    .mocked(calculateRuntimeGlyphMetrics)
    .mockImplementation(async (records) => records.map(({ level, glyph }) => getRuntimeGlyphMetrics(level, glyph)));
  jest.mocked(combineRuntimeKerning).mockResolvedValue(new Map());
  const compress = jest.fn<(format: string, source: { pixels: Uint8Array }) => Promise<{ data: Uint8Array }>>(
    async () => ({ width: 8, height: 8, data: new Uint8Array([1, 2, 3]) })
  );
  jest
    .mocked(createTextureCompressor)
    .mockResolvedValue({ compress } as unknown as Awaited<ReturnType<typeof createTextureCompressor>>);
  jest.mocked(encodeAtlasPng).mockResolvedValue(new Uint8Array([137, 80, 78, 71]));
  const applyColorMargins = jest.fn(async (pixels: Uint8ClampedArray) => {
    pixels.set([91, 52, 27, 0]);
  });
  const terminate = jest.fn();
  jest
    .mocked(createTextureAtlasClusterizer)
    .mockResolvedValue({ applyColorMargins, terminate } as unknown as Awaited<
      ReturnType<typeof createTextureAtlasClusterizer>
    >);

  await expect(generateRuntimeFont(jest.fn())).rejects.toThrow('current bitmap font preview');
  expect(buildFontFamily).not.toHaveBeenCalled();
  const preview = await getSharedFontFamily(
    levels[1],
    [4, 8],
    groups as ReturnType<typeof projectStore$.glyphGroups.get>
  );
  expect(combineRuntimeKerning).toHaveBeenCalledTimes(1);
  expect(calculateRuntimeGlyphMetrics).toHaveBeenCalledTimes(1);
  const files = await generateRuntimeFont(jest.fn());
  expect(combineRuntimeKerning).toHaveBeenCalledTimes(1);
  expect(calculateRuntimeGlyphMetrics).toHaveBeenCalledTimes(1);

  expect(preview.atlases).toHaveLength(2);
  expect(buildFontFamily).toHaveBeenCalledTimes(1);
  expect(Canvas.drawnSources).toHaveLength(0);
  expect(atlasPixels[0].slice(0, 4)).toEqual(new Uint8Array(4));
  expect(preview.atlasPixels[0].slice(4, 8)).toEqual(new Uint8Array([111, 57, 128, 1]));
  expect(jest.mocked(encodeAtlasPng).mock.calls[0][0].slice(8, 12)).toEqual(new Uint8Array([111, 57, 128, 1]));
  expect(jest.mocked(encodeAtlasPng).mock.calls[0][0].slice(4, 8)).toEqual(new Uint8Array([91, 52, 27, 0]));
  expect(compress).toHaveBeenCalledWith('dxt5', expect.objectContaining({ pixels: preview.atlasPixels[0] }));
  expect(writeRuntimeSnapshot).toHaveBeenCalledTimes(1);
  expect(jest.mocked(buildFontFamily).mock.calls[0][1]).toEqual([4, 8]);
  expect(files.map((file) => file.name)).toEqual([
    'font.mbf',
    'font-1.mbf',
    'font.png',
    'font.dxt5',
    'font.etc2',
    'font-1.png',
    'font-1.dxt5',
    'font-1.etc2'
  ]);
  expect(Array.from(files[0].data.subarray(0, 4))).toEqual([77, 66, 70, 49]);
  expect(Array.from(files[1].data.subarray(0, 4))).toEqual([77, 66, 70, 49]);
  const main = files[0].data;
  const view = new DataView(main.buffer, main.byteOffset, main.byteLength);
  const sideCountOffset = 7 + main[6] + 5 + 2;
  expect(main[sideCountOffset]).toBe(1);
  expect(view.getUint32(sideCountOffset + 1, true)).toBe(1);
  expect(view.getUint16(sideCountOffset + 5, true)).toBe(2);
  const directory = sideCountOffset + 7;
  expect([view.getUint32(directory, true), view.getUint32(directory + 12, true)]).toEqual([65, 1041]);
  expect(main[directory + 24]).toBe(128);
  expect(compress).toHaveBeenCalledTimes(4);
  expect(applyColorMargins).toHaveBeenCalledTimes(2);
  expect(terminate).toHaveBeenCalledTimes(1);
  await getSharedFontFamily(
    { ...levels[1], packCanvases: [new Canvas(8, 8), new Canvas(8, 8)] } as unknown as ExportProjectData,
    [4, 8],
    groups as ReturnType<typeof projectStore$.glyphGroups.get>
  );
  expect(buildFontFamily).toHaveBeenCalledTimes(2);
  const published = { ...levels[1], sourceRevision: 2, packCanvases: null };
  const previewGroups = groups as ReturnType<typeof projectStore$.glyphGroups.get>;
  await getSharedFontFamily(published, [4, 8], previewGroups);
  await getSharedFontFamily(
    { ...published, layout: { ...published.layout, packWidth: 256, packHeight: 256, page: 2 } },
    [4, 8],
    previewGroups
  );
  expect(buildFontFamily).toHaveBeenCalledTimes(3);
  await getSharedFontFamily({ ...published, sourceRevision: 3 }, [4, 8], previewGroups);
  expect(buildFontFamily).toHaveBeenCalledTimes(4);
});

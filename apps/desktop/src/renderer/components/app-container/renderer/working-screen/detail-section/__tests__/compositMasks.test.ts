import { beforeEach, expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { CompositeGlyphEffect, type ExportGlyphData, type ExportProjectData } from '@snowb/export-core';
import {
  encodeTextOutlineAutoRequest,
  getCompositeGlyphDrawLayers,
  getCompositeGlyphFillLayers,
  getCompositeGlyphGradientLayer,
  getCompositeGlyphGradientLayers,
  getCompositeGlyphLayer,
  getCompositeGlyphOutlineDescriptor,
  getCompositeGlyphShadowDescriptor,
  gradientGlyphPixels,
  rasterizeTextOutlineAuto
} from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { getFontGlyphs, resolveGlyphFont } from '@snowb/font-renderer';
import { TextDecoder, TextEncoder } from 'node:util';

import { legacyGlyphBake } from '../BitmapFontDetails/editor/file/export/__tests__/legacyGlyphBake';
import { bakeGlyphComposites } from '../BitmapFontDetails/editor/file/export/bakeGlyphComposites';
import {
  createStyleConfig,
  toGlyphRenderConfig
} from '../BitmapFontDetails/editor/store/legend/actions/packingActions';
import { createGlyphGroup } from '../BitmapFontDetails/editor/store/legend/glyphGroups';
import { getGlyphList } from '../BitmapFontDetails/editor/store/legend/glyphStore';
import { getImageGlyphPreview } from '../BitmapFontDetails/editor/store/legend/imageGlyphCache';
import { scaleImageBicubic, scaleImageEffectStyle } from '../BitmapFontDetails/editor/store/legend/imageGlyphEffects';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });
Object.defineProperty(globalThis, 'TextEncoder', { value: TextEncoder, configurable: true });
Object.defineProperty(globalThis, 'TextDecoder', { value: TextDecoder, configurable: true });

const glyphLayers = (glyph: ExportGlyphData) =>
  Array.from(glyph.effects ?? [], ([effect, layers]) =>
    layers.map((layer) => ({ ...layer.toObject(), effect }))
  ).flat();
jest.mock('../BitmapFontDetails/editor/store/legend/actions/packingActions', () => ({
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn()
}));
jest.mock('@snowb/font-renderer', () => ({ getFontGlyphs: jest.fn(), resolveGlyphFont: jest.fn() }));
jest.mock('../BitmapFontDetails/editor/file/export/bakeGlyphComposites', () => ({ bakeGlyphComposites: jest.fn() }));
jest.mock('@snowb/export-core/compositor-wasm', () => {
  const unpackGlyphPixels = (packed: Uint8Array) => ({
    width: packed[0] | (packed[1] << 8),
    height: packed[2] | (packed[3] << 8),
    pixels: packed.subarray(4)
  });
  const packGlyphPixels = (source: { pixels: Uint8Array; width: number; height: number }) => {
    const packed = new Uint8Array(source.pixels.length + 4);
    packed.set([source.width & 255, source.width >> 8, source.height & 255, source.height >> 8]);
    packed.set(source.pixels, 4);
    return packed;
  };
  return {
    packBakedGlyphLevels: jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
      '@snowb/export-core/compositor-wasm'
    ).packBakedGlyphLevels,
    buildGlyphBinary: jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
      '@snowb/export-core/compositor-wasm'
    ).buildGlyphBinary,
    encodeTextOutlineAutoRequest: jest.fn(() => new Uint8Array([71, 80, 84, 72])),
    rasterizeTextOutlineAuto: jest.fn(),
    getCompositeGlyphLayer: jest.fn(),
    getCompositeGlyphInnerShadowDescriptor: jest.fn(),
    getCompositeGlyphOutlineDescriptor: jest.fn(),
    getCompositeGlyphPatternDescriptor: jest.fn(),
    getCompositeGlyphShadowDescriptor: jest.fn(),
    getCompositeGlyphGradientLayer: jest.fn(),
    getCompositeGlyphGradientLayers: jest.fn(),
    getCompositeGlyphDrawLayers: jest.fn(),
    getCompositeGlyphFillLayers: jest.fn(),
    createBasicGlyphBinaries: jest.fn(async (items: Array<{ glyphId: number; raster: Uint8Array }>) => items),
    packBakedGlyphs: jest.fn(async (items: Array<{ glyphId: number; raster: Uint8Array }>) => {
      const source = unpackGlyphPixels(items[0].raster);
      const pixels = new Uint8Array(8 * 8 * 4);
      for (let row = 0; row < source.height; row++)
        pixels.set(
          source.pixels.subarray(row * source.width * 4, (row + 1) * source.width * 4),
          ((row + 2) * 8 + 2) * 4
        );
      return {
        atlas: packGlyphPixels({ pixels, width: 8, height: 8 }),
        placements: [
          { glyphId: items[0].glyphId, x: 2, y: 2, xOffset: 0, yOffset: 0, width: source.width, height: source.height }
        ]
      };
    }),
    gradientGlyphPixels: jest.fn(async (packed: Uint8Array) => {
      const source = unpackGlyphPixels(packed);
      const pixels = new Uint8Array(source.pixels.length);
      for (let offset = 0; offset < pixels.length; offset += 4) {
        pixels.set([255, 255, 255, source.pixels[offset + 3]], offset);
      }
      return packGlyphPixels({ pixels, width: source.width, height: source.height });
    })
  };
});
jest.mock('@snowb/export-core/glyph-build-request', () => ({ createCompositeGlyphFromSettings: jest.fn() }));
jest.mock('src/store/legend/glyphStore', () => ({ getGlyphList: jest.fn(() => []) }));
jest.mock('src/store/legend/imageGlyphEffects', () => ({
  IMAGE_FILL: 1,
  IMAGE_STROKE: 2,
  IMAGE_SHADOW: 4,
  IMAGE_INNER_SHADOW: 8,
  scaleImageBicubic: jest.fn(),
  scaleImageEffectStyle: jest.fn()
}));
jest.mock('src/store/legend/imageGlyphCache', () => ({ getImageGlyphPreview: jest.fn(async () => ({})) }));
jest.mock('src/store/legend/projectStore', () => ({ projectStore$: { current: { text: { get: () => '' } } } }));
jest.mock('src/store/legend/stores/styleStore', () => ({ styleStore$: { style: { get: () => ({}) } } }));
jest.mock('src/store/legend/stores/styleSetterFactory', () => ({ getPatternImage: jest.fn() }));
jest.mock('../BitmapFontDetails/editor/utils/canvasComposition', () => ({
  packAtlasPage: async (
    items: Array<{
      source: { pixels: Uint8Array; width: number; height: number };
      width: number;
      height: number;
    }>
  ) => {
    const size = Math.max(
      1,
      items.reduce((sum, item) => sum + item.width + 4, 0),
      ...items.map((item) => item.height + 4)
    );
    const atlas = createCanvas(size, size);
    const context = atlas.getContext('2d');
    let x = 2;
    const positions = items.map((item, index) => {
      const image = context.createImageData(item.width, item.height);
      image.data.set(item.source.pixels);
      context.putImageData(image, x, 2);
      const position = { index, x: x - 2, y: 0 };
      x += item.width + 4;
      return position;
    });
    return { atlas, size, positions };
  },
  composeCanvas: async (
    width: number,
    height: number,
    sources: Array<ReturnType<typeof createCanvas> | { pixels: Uint8Array; width: number; height: number }>,
    commands: Array<{
      source: number;
      sx: number;
      sy: number;
      sw: number;
      sh: number;
      dx: number;
      dy: number;
      dw: number;
      dh: number;
    }>
  ) => {
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    for (const command of commands) {
      const source = sources[command.source];
      if ('pixels' in source) {
        const image = context.createImageData(source.width, source.height);
        image.data.set(source.pixels);
        context.putImageData(image, command.dx, command.dy);
      } else {
        context.drawImage(
          source,
          command.sx,
          command.sy,
          command.sw,
          command.sh,
          command.dx,
          command.dy,
          command.dw,
          command.dh
        );
      }
    }
    return canvas;
  }
}));

beforeEach(() => {
  jest.mocked(getImageGlyphPreview).mockReset().mockResolvedValue({ binary: undefined } as never);
  jest.mocked(getCompositeGlyphGradientLayers).mockReset();
  jest.mocked(getCompositeGlyphFillLayers).mockReset();
  jest.mocked(getCompositeGlyphFillLayers).mockImplementation(async (binary, level) =>
    (await getCompositeGlyphGradientLayers(binary, level))?.map((layer) => ({
      ...layer,
      kind: layer.intrinsicColor ? 'imageOverlay' : 'gradient'
    })) as never
  );
});

function whiteMask(size: number) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

const gradientDescriptor = (index: number, tint: number, pixels: Uint8Array, xOffset = 0, yOffset = 0, intrinsicColor = false) => ({
  index,
  tint,
  xOffset,
  yOffset,
  blend: 'source-over' as const,
  intrinsicColor,
  pixels
});

function mockGeneratedGradients(): void {
  jest.mocked(createCompositeGlyphFromSettings).mockImplementation(async (_glyphId, levels) => levels[0].basic);
  jest.mocked(getCompositeGlyphGradientLayer).mockImplementation(async (binary) => binary);
  jest.mocked(getCompositeGlyphGradientLayers).mockImplementation(async (binary) => {
    const calls = jest.mocked(createCompositeGlyphFromSettings).mock.calls;
    const stops = calls[calls.length - 1][1][0].gradient!.stops;
    const count = stops.length;
    const base = Math.floor((count - 1) / 2);
    const order = [
      base,
      ...Array.from({ length: count - base - 1 }, (_, index) => base + index + 1),
      ...Array.from({ length: base }, (_, index) => base - index - 1)
    ];
    return order.map((index) =>
      gradientDescriptor(
        index,
        new DataView(stops[index].color.buffer, stops[index].color.byteOffset, 4).getUint32(0, false),
        binary
      )
    );
  });
}

test('three gradient levels send geometry and stop indices to Rust', async () => {
  mockGeneratedGradients();
  const { gradientLayer } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const fill = {
    type: 1,
    color: '#fff',
    gradient: {
      type: 0,
      angle: 0,
      palette: [
        { offset: 0, color: '#f00' },
        { offset: 0.5, color: '#0f0' },
        { offset: 1, color: '#00f' }
      ]
    },
    patternTexture: { repetition: 'repeat', scale: 1 }
  };
  const layers = await Promise.all(
    [0, 1, 2].map((index) => gradientLayer(whiteMask(16) as unknown as HTMLCanvasElement, fill, index))
  );
  const alpha = (layer: number, x: number) => layers[layer].getContext('2d')!.getImageData(x, 8, 1, 1).data[3];
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledTimes(3);
  expect(jest.mocked(getCompositeGlyphGradientLayer).mock.calls.map(([, level, index]) => [level, index])).toEqual([
    [0, 0],
    [0, 1],
    [0, 2]
  ]);
  expect(alpha(1, 1)).toBe(255);
  expect(alpha(0, 8)).toBe(255);
  expect(alpha(2, 14)).toBe(255);
  for (const layer of layers) {
    const pixels = layer.getContext('2d')!.getImageData(0, 8, 16, 1).data;
    const index = Array.from({ length: 16 }, (_, x) => x).find((x) => pixels[x * 4 + 3] > 128)!;
    const pixel = pixels.subarray(index * 4, index * 4 + 4);
    expect(pixel[0]).toBe(255);
    expect(pixel[1]).toBe(255);
    expect(pixel[2]).toBe(255);
  }
});

test('nine-stop gradients use one retained full-state mask request', async () => {
  mockGeneratedGradients();
  const { gradientLayer } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const fill = {
    type: 1,
    gradient: {
      type: 0,
      angle: 0,
      palette: Array.from({ length: 9 }, (_, index) => ({ offset: index / 8, color: '#fff' }))
    }
  } as never;

  await gradientLayer(whiteMask(4) as unknown as HTMLCanvasElement, fill, 8);

  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      expect.objectContaining({
        gradient: expect.objectContaining({ stops: expect.arrayContaining([expect.objectContaining({ offset: 1 })]) })
      })
    ],
    'text'
  );
  expect(getCompositeGlyphGradientLayer).toHaveBeenCalledWith(expect.any(Uint8Array), 0, 8);
  expect(gradientGlyphPixels).not.toHaveBeenCalled();
});

test('gradients beyond the full-state stop limit keep the transient mask path', async () => {
  const { gradientLayer } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const fill = {
    type: 1,
    gradient: {
      type: 0,
      angle: 0,
      palette: Array.from({ length: 17 }, (_, index) => ({ offset: index / 16, color: '#fff' }))
    }
  } as never;

  await gradientLayer(whiteMask(4) as unknown as HTMLCanvasElement, fill, 0);

  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
  expect(gradientGlyphPixels).toHaveBeenCalledWith(
    expect.any(Uint8Array),
    0,
    0,
    Array.from({ length: 17 }, (_, index) => index / 16),
    0
  );
});

test('composite pattern fill sends its basic mask to Rust', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    fill: { type: 2, patternTexture: { repetition: 'repeat', scale: 1 } }
  } as never);
  jest.mocked(getFontGlyphs).mockImplementation(
    () =>
      ({
        canvas: whiteMask(4) as never,
        glyphs: new Map([
          [
            'A',
            {
              letter: 'A',
              width: 4,
              height: 4,
              canvasX: 0,
              canvasY: 0,
              trimOffsetLeft: 0,
              trimOffsetTop: 0
            }
          ]
        ])
      }) as never
  );
  const pixels = new Uint8Array(4 * 4 * 4);
  pixels.set([255, 0, 0, 255]);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([91]));
  jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([{
    kind: 'pattern',
    index: 0,
    xOffset: 0,
    yOffset: 0,
    tint: 0,
    intrinsicColor: true,
    pixels: new Uint8Array([4, 0, 4, 0, ...pixels])
  }]);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 4, height: 4, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    65,
    [
      expect.objectContaining({
        basic: expect.any(Uint8Array),
        pattern: { scale: 1, repetition: 0, raster: expect.any(Uint8Array) }
      })
    ],
    'textMask'
  );
  expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(new Uint8Array([91]), 0);
  const fillLayer = glyphLayers(result.levels[0].glyphList[0]).find((layer) => layer.effect === CompositeGlyphEffect.Fill)!;
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(fillLayer.sprite)).toBeUndefined();
  const atlasPixel = (
    result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(fillLayer.x, fillLayer.y, 1, 1).data;
  expect(atlasPixel).toEqual(new Uint8ClampedArray([255, 0, 0, 255]));
});

test('inner shadow mask includes the edge of a tightly cropped glyph', async () => {
  const { innerShadowMask } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const pixels = new Uint8Array(12 * 12 * 4);
  pixels.set([255, 255, 255, 100], (6 * 12 + 1) * 4);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([92]));
  jest.mocked(getCompositeGlyphLayer).mockResolvedValue(new Uint8Array([12, 0, 12, 0, ...pixels]));
  const shadow = await innerShadowMask(whiteMask(12) as unknown as HTMLCanvasElement, 1, 2, 0);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      expect.objectContaining({
        innerShadow: { blur: 1, offsetX: 2, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
      })
    ],
    'text'
  );
  expect(getCompositeGlyphLayer).toHaveBeenCalledWith(new Uint8Array([92]), 0, 'innerShadow');
  expect(shadow.getContext('2d')!.getImageData(1, 6, 1, 1).data[3]).toBeGreaterThan(0);
  expect(shadow.getContext('2d')!.getImageData(11, 6, 1, 1).data[3]).toBeLessThan(255);
});

test('flood fill repairs weak outline interiors while preserving counters', async () => {
  const { fillOutlineInterior } =
    await import('../BitmapFontDetails/editor/file/export/__tests__/legacyFillOutlineInterior');
  const outline = createCanvas(13, 13);
  const outlineCtx = outline.getContext('2d');
  outlineCtx.fillStyle = '#fff';
  outlineCtx.fillRect(1, 1, 11, 1);
  outlineCtx.fillRect(1, 11, 11, 1);
  outlineCtx.fillRect(1, 1, 1, 11);
  outlineCtx.fillRect(11, 1, 1, 11);
  outlineCtx.fillStyle = 'rgba(255,255,255,0.3)';
  outlineCtx.fillRect(2, 2, 9, 9);
  outlineCtx.clearRect(5, 5, 3, 3);
  const fill = createCanvas(13, 13);
  const fillCtx = fill.getContext('2d');
  fillCtx.fillStyle = '#fff';
  fillCtx.fillRect(3, 3, 7, 7);
  fillCtx.clearRect(5, 5, 3, 3);
  const bridge = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
    '@snowb/export-core/compositor-wasm'
  );
  const builder = jest.requireActual<typeof import('@snowb/export-core/glyph-build-request')>(
    '@snowb/export-core/glyph-build-request'
  );
  const packed = (ctx: typeof fillCtx) =>
    packGlyphPixels({
      width: 13,
      height: 13,
      pixels: new Uint8Array(ctx.getImageData(0, 0, 13, 13).data)
    });
  const color = new Uint8Array([255, 255, 255, 255]);
  const binary = await builder.createCompositeGlyphFromSettings(
    65,
    [
      {
        basic: packed(fillCtx),
        gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color }] },
        outline: { width: 1, color },
        textStroke: {
          pixels: packed(outlineCtx),
          repairInterior: true,
          fillTrimLeft: 0,
          fillTrimTop: 0,
          trimOffsetLeft: 0,
          trimOffsetTop: 0
        }
      }
    ],
    'textMask'
  );
  fillOutlineInterior(outline as unknown as OffscreenCanvas, fill as unknown as HTMLCanvasElement, 0, 0);
  expect((await bridge.getCompositeGlyphOutlineDescriptor(binary, 0)).pixels).toEqual(packed(outlineCtx));
  const alpha = (x: number, y: number) => outlineCtx.getImageData(x, y, 1, 1).data[3];
  expect(alpha(2, 6)).toBe(255);
  expect(alpha(6, 6)).toBe(0);
  expect(alpha(0, 6)).toBe(0);
});

test('an image glyph without effects has one original image sprite', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = createCanvas(2, 2);
  source.getContext('2d').fillStyle = '#ef0000';
  source.getContext('2d').fillRect(0, 0, 2, 2);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 0 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation(async (canvas) => canvas);
  jest.mocked(scaleImageEffectStyle).mockReturnValue({} as never);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 2, height: 2 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases(
    [level],
    [createGlyphGroup('Latin', ''), { ...createGlyphGroup('Symbols', '★'), useOwnAtlas: true }],
    72
  );
  const glyph = result.levels[0].glyphList[0];
  const layers = glyphLayers(glyph);
  expect(glyph.page).toBe(1);
  expect(layers).toHaveLength(1);
  expect(layers[0].effect).toBe(CompositeGlyphEffect.Image);
  expect('page' in layers[0]).toBe(false);
  const pixel = (
    result.atlases[glyph.page].getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(layers[0].x, layers[0].y, 1, 1).data;
  expect(pixel[0]).toBeGreaterThan(200);
});

test('baked atlas uses the same image glyph layers', async () => {
  jest
    .mocked(bakeGlyphComposites)
    .mockImplementation(async (levels) => levels.map((glyphs) => glyphs.map(legacyGlyphBake)));
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = createCanvas(2, 2);
  source.getContext('2d').fillStyle = '#ef0000';
  source.getContext('2d').fillRect(0, 0, 2, 2);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 0 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation(async (canvas) => canvas);
  jest.mocked(scaleImageEffectStyle).mockReturnValue({} as never);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 2, height: 2 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72, true);
  const glyph = result.levels[0].glyphList[0];
  expect(glyph.effects).toBeUndefined();
  const pixel = (
    result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(glyph.x + result.levels[0].layout.padding, glyph.y + result.levels[0].layout.padding, 1, 1).data;
  expect(Array.from(pixel)).toEqual([239, 0, 0, 255]);
});

test('a transparent image tint uses normal layer composition', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = createCanvas(1, 1);
  source.getContext('2d').fillStyle = '#0000ff';
  source.getContext('2d').fillRect(0, 0, 1, 1);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 1 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation(async (canvas) => canvas);
  jest.mocked(scaleImageEffectStyle).mockReturnValue({ fill: { type: 0, color: 'rgba(255,0,0,0.5)' } } as never);
  const previewBinary = new Uint8Array([77]);
  jest
    .mocked(getImageGlyphPreview)
    .mockResolvedValue({ canvas: source as never, padding: 0, binary: previewBinary });
  jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([
    { ...gradientDescriptor(0, 0, packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([0, 0, 255, 255]) }), 0, 0, true), kind: 'basic' },
    { ...gradientDescriptor(0, 0, packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 0, 0, 128]) }), 0, 0, true), kind: 'imageOverlay' }
  ]);
  jest.mocked(getCompositeGlyphGradientLayers)
    .mockResolvedValue([
      gradientDescriptor(
        0,
        0xff000080,
        packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) })
      )
    ]);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 1, height: 1 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  expect(layers.map((layer) => layer.effect)).toEqual([CompositeGlyphEffect.Image, CompositeGlyphEffect.Fill]);
  expect(layers.every((layer) => !('blend' in layer))).toBe(true);
  expect(getImageGlyphPreview).toHaveBeenCalledWith(source as never, 1, expect.anything(), 1);
  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
  expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(previewBinary, 0);
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(layers[1].sprite)).toBeUndefined();
  const [red, , blue, alpha] = legacyGlyphBake(result.composites[0][0]);
  expect(red).toBeGreaterThan(120);
  expect(blue).toBeGreaterThan(120);
  expect(alpha).toBe(255);

  jest.mocked(getImageGlyphPreview).mockResolvedValueOnce({ canvas: source as never, padding: 0 });
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValueOnce(new Uint8Array([78]));
  const fallback = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);
  const fallbackLayers = glyphLayers(fallback.levels[0].glyphList[0]);
  expect(fallback.tints.get(CompositeGlyphEffect.Fill)?.get(fallbackLayers[1].sprite)).toBe(0xff000080);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      expect.objectContaining({
        gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 128]) }] }
      })
    ],
    'text'
  );
});

test('an image gradient reuses the preview binary as one colored overlay', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = whiteMask(1);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 1 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation(async (canvas) => canvas);
  jest.mocked(scaleImageEffectStyle).mockReturnValue({
    fill: {
      type: 1,
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#ff0000' },
          { offset: 1, color: '#0000ff' }
        ]
      }
    }
  } as never);
  const binary = new Uint8Array([79]);
  jest.mocked(getImageGlyphPreview).mockResolvedValue({ canvas: source as never, padding: 0, binary });
  const mask = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) });
  jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([
    { ...gradientDescriptor(0, 0, packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) }), 0, 0, true), kind: 'basic' },
    { ...gradientDescriptor(0, 0, mask, 0, 0, true), kind: 'imageOverlay' }
  ]);
  jest.mocked(getCompositeGlyphGradientLayers)
    .mockResolvedValue([
      gradientDescriptor(0, 0xff0000ff, mask),
      gradientDescriptor(1, 0x0000ffff, mask)
    ]);
  jest.mocked(createCompositeGlyphFromSettings).mockClear();
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 1, height: 1 }],
    packCanvases: []
  } as unknown as ExportProjectData;

  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);

  expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(binary, 0);
  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  expect(layers.map((layer) => layer.effect)).toEqual([
    CompositeGlyphEffect.Image,
    CompositeGlyphEffect.Fill
  ]);
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(layers[1].sprite)).toBeUndefined();

  jest.mocked(getImageGlyphPreview).mockResolvedValueOnce({ canvas: source as never, padding: 0 });
  const fallback = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);
  expect(getCompositeGlyphGradientLayers).toHaveBeenCalledTimes(1);
  expect(glyphLayers(fallback.levels[0].glyphList[0]).map((layer) => layer.effect)).toEqual([
    CompositeGlyphEffect.Image,
    CompositeGlyphEffect.Fill,
    CompositeGlyphEffect.Fill
  ]);
});

test('each font size receives its own image sprite', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = whiteMask(2);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 0 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation((_, scale) => whiteMask(Math.round(2 * scale)) as never);
  jest.mocked(scaleImageEffectStyle).mockReturnValue({} as never);
  const level = (size: number) =>
    ({
      outputFont: { size, lineHeight: size },
      style: { font: { size } },
      layout: { page: 1, padding: 0, spacing: 1 },
      glyphList: [{ letter: '★', width: size / 36, height: size / 36 }],
      packCanvases: []
    }) as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level(72), level(144)], [createGlyphGroup('Latin', '★')], 72);
  expect(glyphLayers(result.levels[0].glyphList[0])[0].width).toBe(2);
  expect(glyphLayers(result.levels[1].glyphList[0])[0].width).toBe(4);
  expect(glyphLayers(result.levels[0].glyphList[0])[0].sprite).not.toBe(
    glyphLayers(result.levels[1].glyphList[0])[0].sprite
  );
});

test('a three-stop text fill uses Rust mask order and tint values', async () => {
  mockGeneratedGradients();
  jest.mocked(getCompositeGlyphDrawLayers).mockImplementation(async (binary, level) =>
    (await getCompositeGlyphGradientLayers(binary,level)).map(layer => ({...layer, kind:'gradient' as const})));
  jest.mocked(getCompositeGlyphGradientLayers).mockImplementation(async (binary) => [
    gradientDescriptor(1, 0x12345678, binary, 1, 2),
    gradientDescriptor(2, 0x90abcdef, binary),
    gradientDescriptor(0, 0x11223344, binary)
  ]);
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    fill: {
      type: 1,
      color: '#fff',
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#f00' },
          { offset: 0.5, color: '#0f0' },
          { offset: 1, color: '#00f' }
        ]
      },
      patternTexture: { repetition: 'repeat', scale: 1 }
    }
  } as never);
  jest.mocked(getFontGlyphs).mockImplementation(
    () =>
      ({
        canvas: whiteMask(16) as never,
        glyphs: new Map([
          ['A', { letter: 'A', width: 16, height: 16, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 }]
        ])
      }) as never
  );
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 16, height: 16, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  expect(layers).toHaveLength(3);
  expect(layers.map((layer) => result.tints.get(layer.effect)?.get(layer.sprite))).toEqual([
    0x12345678, 0x90abcdef, 0x11223344
  ]);
  expect(layers.every((layer) => layer.effect === CompositeGlyphEffect.Fill)).toBe(true);
  expect([layers[0].xOffset, layers[0].yOffset]).toEqual([1, 2]);
  expect(new Set(layers.map((layer) => layer.sprite)).size).toBe(3);
  expect(getCompositeGlyphGradientLayers).toHaveBeenCalledTimes(1);
  expect(getCompositeGlyphGradientLayer).not.toHaveBeenCalled();
  expect(gradientGlyphPixels).not.toHaveBeenCalled();
});

test('a larger gradient family waits for mask rendering before packing', async () => {
  mockGeneratedGradients();
  jest.mocked(getCompositeGlyphDrawLayers).mockImplementation(async (binary, level) =>
    (await getCompositeGlyphGradientLayers(binary,level)).map(layer => ({...layer, kind:'gradient' as const})));
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const letters = Array.from('ABCDEFGHIJKLMNOP');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    fill: {
      type: 1,
      color: '#fff',
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#f00' },
          { offset: 1, color: '#00f' }
        ]
      },
      patternTexture: { repetition: 'repeat', scale: 1 }
    }
  } as never);
  jest.mocked(getFontGlyphs).mockReturnValue({
    canvas: whiteMask(4) as never,
    glyphs: new Map(
      letters.map((letter) => [
        letter,
        { letter, width: 4, height: 4, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 }
      ])
    )
  } as never);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: letters.map((letter) => ({ letter, width: 4, height: 4, trimOffsetLeft: 0, trimOffsetTop: 0 })),
    packCanvases: []
  } as unknown as ExportProjectData;

  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', letters.join(''))], 72);
  expect(result.levels[0].glyphList.every((glyph) => glyphLayers(glyph).length === 2)).toBe(true);
  const firstLayer = glyphLayers(result.levels[0].glyphList[0])[0];
  expect(
    (result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D).getImageData(
      firstLayer.x,
      firstLayer.y,
      1,
      1
    ).data[3]
  ).toBeGreaterThan(0);
});

test('an unblurred shadow uses the retained mask, tint, and offset', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    fill: { type: 0, color: '#f00' },
    shadow: { color: 'rgba(0,0,0,0.5)', blur: 0, offsetX: 2, offsetY: 3 }
  } as never);
  jest.mocked(getFontGlyphs).mockImplementation(
    () =>
      ({
        canvas: whiteMask(4) as never,
        glyphs: new Map([
          ['A', { letter: 'A', width: 4, height: 4, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 }]
        ])
      }) as never
  );
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([90]));
  const basic = packGlyphPixels({ width: 4, height: 4, pixels: new Uint8Array(64).fill(255) });
  jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([
    {...gradientDescriptor(0, 0x00000080, basic, 2, 3),kind:'shadow'},
    {...gradientDescriptor(0,0x12345678,basic),kind:'gradient'}
  ]);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 4, height: 4, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  expect(result.textPreviews[0].get('A')).toEqual(new Uint8Array([90]));
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  expect(layers.map((layer) => layer.effect)).toEqual([CompositeGlyphEffect.Shadow, CompositeGlyphEffect.Fill]);
  expect([...result.levels[0].glyphList[0].effects!.keys()]).toEqual([
    CompositeGlyphEffect.Shadow,
    CompositeGlyphEffect.Fill
  ]);
  expect(layers[0].sprite).not.toBe(layers[1].sprite);
  expect(layers[0].xOffset).toBe(2);
  expect(layers[0].yOffset).toBe(3);
  expect(result.tints.get(CompositeGlyphEffect.Shadow)?.get(layers[0].sprite)).toBe(0x00000080);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    65,
    [expect.objectContaining({ gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 255]) }] } })],
    'textMask'
  );
  expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(new Uint8Array([90]), 0);
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(layers[1].sprite)).toBe(0x12345678);
});

test('text shadow blur uses a Rust-generated white mask', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    fill: { type: 0, color: '#fff' },
    shadow: { color: '#000', blur: 1, offsetX: 0, offsetY: 0 }
  } as never);
  jest.mocked(getFontGlyphs).mockImplementation(
    () =>
      ({
        canvas: whiteMask(4) as never,
        glyphs: new Map([
          [
            'A',
            {
              letter: 'A',
              width: 4,
              height: 4,
              canvasX: 0,
              canvasY: 0,
              trimOffsetLeft: 0,
              trimOffsetTop: 0
            }
          ]
        ])
      }) as never
  );
  const pixels = new Uint8Array(10 * 10 * 4);
  pixels.set([255, 255, 255, 128], (5 * 10 + 5) * 4);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([93]));
  const basic = packGlyphPixels({ width: 4, height: 4, pixels: new Uint8Array(64).fill(255) });
  jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([
    {...gradientDescriptor(0, 0x000000ff, packGlyphPixels({width:10,height:10,pixels}), -3, -3),kind:'shadow'},
    {...gradientDescriptor(0,0x12345678,basic),kind:'gradient'}
  ]);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 4, height: 4, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    65,
    [expect.objectContaining({ shadow: { blur: 1, offsetX: 0, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) } })],
    'textMask'
  );
  expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(new Uint8Array([93]), 0);
  const shadow = glyphLayers(result.levels[0].glyphList[0]).find(
    (layer) => layer.effect === CompositeGlyphEffect.Shadow
  )!;
  expect(shadow.width).toBe(10);
});

test('image outline and its shadow contain an opaque white glyph interior', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = whiteMask(4);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 2 | 4 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation(async (canvas) => canvas);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([94]));
  jest.mocked(getImageGlyphPreview).mockResolvedValue({ binary: undefined } as never);
  jest.mocked(getCompositeGlyphOutlineDescriptor).mockReset().mockResolvedValue({
    xOffset: -1,
    yOffset: -1,
    tint: 0x0000ffff,
    blend: 'source-over',
    pixels: packGlyphPixels({ width: 6, height: 6, pixels: new Uint8Array(6 * 6 * 4).fill(255) })
  });
  jest
    .mocked(getCompositeGlyphShadowDescriptor)
    .mockReset()
    .mockResolvedValueOnce({
      xOffset: 0,
      yOffset: 0,
      tint: 0x000000ff,
      blend: 'source-over',
      pixels: packGlyphPixels({ width: 4, height: 4, pixels: new Uint8Array(4 * 4 * 4).fill(255) })
    })
    .mockResolvedValueOnce({
      xOffset: 0,
      yOffset: 0,
      tint: 0x000000ff,
      blend: 'source-over',
      pixels: packGlyphPixels({ width: 6, height: 6, pixels: new Uint8Array(6 * 6 * 4).fill(255) })
    });
  jest.mocked(scaleImageEffectStyle).mockReturnValue({
    stroke: { type: 0, color: '#00f', width: 1, strokeType: 0 },
    shadow: { color: '#000', blur: 0, offsetX: 0, offsetY: 0 }
  } as never);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 6, height: 6 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [expect.objectContaining({ outline: { width: 1, color: new Uint8Array([0, 0, 255, 255]) } })],
    'image'
  );
  expect(getCompositeGlyphOutlineDescriptor).toHaveBeenCalledWith(new Uint8Array([94]), 0);
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  const outline = layers.find((layer) => layer.effect === CompositeGlyphEffect.Stroke)!;
  const outlineShadow = layers.find((layer) => layer.effect === CompositeGlyphEffect.Shadow && layer.width === 6)!;
  expect(outlineShadow).toBeDefined();
  expect(outlineShadow.sprite).not.toBe(outline.sprite);
  expect(layers.indexOf(outline)).toBeLessThan(
    layers.findIndex((layer) => layer.effect === CompositeGlyphEffect.Image)
  );
  const pixel = (
    result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(outline.x + 3, outline.y + 3, 1, 1).data;
  expect(pixel).toEqual(new Uint8ClampedArray([255, 255, 255, 255]));
});

test('image shadow blur uses the Rust mask path during composite export', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = whiteMask(4);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 4 }
    ] as never);
  jest.mocked(scaleImageBicubic).mockImplementation(async (canvas) => canvas);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([95]));
  jest
    .mocked(getCompositeGlyphShadowDescriptor)
    .mockReset()
    .mockResolvedValue({
      xOffset: -1,
      yOffset: -3,
      tint: 0x000000ff,
      blend: 'source-over',
      pixels: packGlyphPixels({ width: 10, height: 10, pixels: new Uint8Array(10 * 10 * 4).fill(255) })
    });
  jest.mocked(scaleImageEffectStyle).mockReturnValue({
    shadow: { color: '#000', blur: 1, offsetX: 2, offsetY: 0 }
  } as never);
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 4, height: 4 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [expect.objectContaining({ shadow: { blur: 1, offsetX: 2, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) } })],
    'text'
  );
  expect(getCompositeGlyphShadowDescriptor).toHaveBeenCalledWith(new Uint8Array([95]), 0);
  const shadow = glyphLayers(result.levels[0].glyphList[0]).find(
    (layer) => layer.effect === CompositeGlyphEffect.Shadow
  )!;
  expect(shadow.width).toBe(10);
  expect(shadow.xOffset).toBe(-1);
});

function enableTextCompositor() {
  const bridge = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
    '@snowb/export-core/compositor-wasm'
  );
  const builder = jest.requireActual<typeof import('@snowb/export-core/glyph-build-request')>(
    '@snowb/export-core/glyph-build-request'
  );
  jest.mocked(createCompositeGlyphFromSettings).mockImplementationOnce(builder.createCompositeGlyphFromSettings);
  jest.mocked(getCompositeGlyphDrawLayers).mockImplementationOnce(bridge.getCompositeGlyphDrawLayers);
  return bridge;
}

test('text outline keeps a filled interior and draws before the fill', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    fill: { type: 0, color: '#f00' },
    stroke: { type: 0, color: '#00f', width: 1, strokeType: 0 }
  } as never);
  jest.mocked(getFontGlyphs).mockImplementation((_, config) => {
    const canvas = createCanvas(6, 6);
    const ctx = canvas.getContext('2d');
    if (config.stroke) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 6, 6);
    }
    if (config.fill.color === 'rgba(255,255,255,1)') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(1, 1, 4, 4);
    }
    return {
      canvas,
      glyphs: new Map([
        ['A', { letter: 'A', width: 6, height: 6, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 }]
      ])
    } as never;
  });
  const bridge = enableTextCompositor();
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 6, height: 6, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  expect(await bridge.isValidGlyphBinary(result.textPreviews[0].get('A')!, 'A', 1)).toBe(true);
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  expect(layers.map((layer) => layer.effect)).toEqual([CompositeGlyphEffect.Stroke, CompositeGlyphEffect.Fill]);
  const outline = layers[0];
  const pixel = (
    result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(outline.x + 3, outline.y + 3, 1, 1).data;
  expect(pixel).toEqual(new Uint8ClampedArray([255, 255, 255, 255]));
});

test('adapted text outline uses Rust cropped bounds without a Canvas stroke render', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    font: { fonts: [], size: 72, sharp: 0 },
    fill: { type: 0, color: '#f00' },
    stroke: { type: 0, color: '#00f', width: 4.5, strokeType: 0, lineCap: 'round', lineJoin: 'round' }
  } as never);
  const adapted = {
    ascender: 800,
    unitsPerEm: 1000,
    charToGlyph: () => ({
      getPath: () => ({
        commands: [
          { type: 'M', x: 0, y: 0 },
          { type: 'L', x: 1, y: 1 }
        ]
      })
    })
  } as never;
  jest.mocked(resolveGlyphFont).mockReturnValueOnce(adapted).mockReturnValueOnce(adapted);
  jest.mocked(getFontGlyphs).mockImplementation(
    (_, config) =>
      ({
        canvas: whiteMask(6) as never,
        glyphs: new Map([
          [
            'A',
            {
              letter: 'A',
              width: 6,
              height: 6,
              canvasX: 0,
              canvasY: 0,
              trimOffsetLeft: config.stroke ? -2 : -7,
              trimOffsetTop: config.stroke ? -3 : -8
            }
          ]
        ])
      }) as never
  );
  const pixels = new Uint8Array(6 * 6 * 4);
  pixels.set([255, 255, 255, 77], 0);
  jest.mocked(rasterizeTextOutlineAuto).mockResolvedValueOnce({
    pixels: packGlyphPixels({ width: 6, height: 6, pixels }),
    trimOffsetLeft: -2,
    trimOffsetTop: -3
  });
  const bridge = enableTextCompositor();
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 6, height: 6, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  const retained = result.textPreviews[0].get('A')!;
  expect(await bridge.isValidGlyphBinary(retained, 'A', 1)).toBe(true);
  expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(retained, 0);
  expect(await bridge.getCompositeGlyphOutlineDescriptor(retained, 0)).toMatchObject({
    xOffset: -5,
    yOffset: -5,
    tint: 0x0000ffff
  });
  expect(encodeTextOutlineAutoRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      strokeWidth: 4.5,
      lineCap: 'round',
      lineJoin: 'round'
    })
  );
  expect(rasterizeTextOutlineAuto).toHaveBeenCalledWith(new Uint8Array([71, 80, 84, 72]));
  expect(getFontGlyphs).toHaveBeenCalledTimes(1);
  const stroke = glyphLayers(result.levels[0].glyphList[0]).find(
    (layer) => layer.effect === CompositeGlyphEffect.Stroke
  )!;
  expect([stroke.xOffset, stroke.yOffset]).toEqual([2, 3]);
  const pixel = (
    result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(stroke.x, stroke.y, 1, 1).data;
  expect(pixel[3]).toBe(77);
});

test('baked pages pack retained text and shared image previews at both sizes without another bake', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const bridge = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
    '@snowb/export-core/compositor-wasm'
  );
  const source = whiteMask(1);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: 'Б', selected: true, rawSource: source, scale: 1, effectFlags: 0 }
    ] as never);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({ fill: { type: 0, color: '#ff0000' } } as never);
  jest.mocked(getFontGlyphs).mockReturnValue({
    canvas: source,
    glyphs: new Map([['A', { width: 1, height: 1, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 }]])
  } as never);
  const levels = [8, 16].map(
    (size) =>
      ({
        outputFont: { size, lineHeight: size },
        style: { font: { size } },
        layout: { padding: 0 },
        glyphList: [
          { letter: 'A', width: 3, height: 3, trimOffsetLeft: 1, trimOffsetTop: 1 },
          { letter: 'Б', width: 3, height: 3 },
          { letter: ' ', width: 0, height: 0 }
        ],
        packCanvases: []
      }) as unknown as ExportProjectData
  );
  for (const red of [48, 112]) {
    enableTextCompositor();
    jest.mocked(getCompositeGlyphDrawLayers).mockImplementationOnce(bridge.getCompositeGlyphDrawLayers);
    const binary = await bridge.createBasicGlyphBinary(
      0,
      packGlyphPixels({
        width: 1,
        height: 1,
        pixels: new Uint8Array([red, 100, 200, 255])
      })
    );
    jest.mocked(getImageGlyphPreview).mockResolvedValueOnce({ canvas: source as never, padding: 0, binary });
  }
  const groups = [createGlyphGroup('Latin', 'A '), { ...createGlyphGroup('Cyrillic', 'Б'), useOwnAtlas: true }];
  const result = await buildCompositAtlases(levels, groups, 16, true);
  expect(bakeGlyphComposites).not.toHaveBeenCalled();
  expect(result.atlasNames).toEqual(['Latin', 'Cyrillic']);
  for (const [level, data] of result.levels.entries()) {
    for (const [page, glyph] of data.glyphList.slice(0, 2).entries()) {
      expect(glyph.page).toBe(page);
      const canvas = result.atlases[page] as OffscreenCanvas;
      const pixels = canvas
        .getContext('2d')!
        .getImageData(glyph.x + data.layout.padding, glyph.y + data.layout.padding, 3, 3).data;
      expect(pixels[3]).toBe(0);
      expect([...pixels.slice(16, 20)]).toEqual(page === 0 ? [255, 0, 0, 255] : [level ? 112 : 48, 100, 200, 255]);
    }
  }
});

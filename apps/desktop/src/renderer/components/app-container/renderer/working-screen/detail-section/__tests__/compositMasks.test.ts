import { beforeEach, expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { CompositeGlyphEffect, type ExportGlyphData, type ExportProjectData } from '@snowb/export-core';
import {
  encodeTextOutlineAutoRequest,
  packCompositePage,
  rasterizeTextOutlineAuto
} from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { getFontGlyphs, resolveGlyphFont } from '@snowb/font-renderer';
import { TextDecoder, TextEncoder } from 'node:util';

import {
  createStyleConfig,
  toGlyphRenderConfig
} from '../BitmapFontDetails/editor/store/legend/actions/packingActions';
import { createGlyphGroup } from '../BitmapFontDetails/editor/store/legend/glyphGroups';
import { getGlyphList } from '../BitmapFontDetails/editor/store/legend/glyphStore';
import { getImageGlyphPreview } from '../BitmapFontDetails/editor/store/legend/imageGlyphCache';
import { scaleGlyphEffectStyle } from '../BitmapFontDetails/editor/store/legend/imageGlyphEffects';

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
jest.mock('@snowb/export-core/compositor-wasm', () => {
  const bridge = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
    '@snowb/export-core/compositor-wasm'
  );
  return {
    ...bridge,
    packCompositePage: jest.fn(bridge.packCompositePage),
    encodeTextOutlineAutoRequest: jest.fn(() => new Uint8Array([71, 80, 84, 72])),
    rasterizeTextOutlineAuto: jest.fn()
  };
});
jest.mock('@snowb/export-core/glyph-build-request', () => ({
  createCompositeGlyphFromSettings: jest.fn(
    jest.requireActual<typeof import('@snowb/export-core/glyph-build-request')>(
      '@snowb/export-core/glyph-build-request'
    ).createCompositeGlyphFromSettings
  )
}));
jest.mock('src/store/legend/glyphStore', () => ({ getGlyphList: jest.fn(() => []) }));
jest.mock('src/store/legend/imageGlyphEffects', () => ({
  IMAGE_FILL: 1,
  IMAGE_STROKE: 2,
  IMAGE_SHADOW: 4,
  IMAGE_INNER_SHADOW: 8,
  scaleGlyphEffectStyle: jest.fn()
}));
jest.mock('src/store/legend/imageGlyphCache', () => ({ getImageGlyphPreview: jest.fn(async () => ({})) }));
jest.mock('src/store/legend/projectStore', () => ({ projectStore$: { current: { text: { get: () => '' } } } }));
jest.mock('src/store/legend/stores/styleStore', () => ({ styleStore$: { style: { get: () => ({}) } } }));
jest.mock('src/store/legend/stores/styleSetterFactory', () => ({ getPatternImage: jest.fn() }));
beforeEach(() => {
  jest.mocked(getImageGlyphPreview).mockReset();
});

function whiteMask(size: number) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

test.each([3, 9, 17])('retains %i gradient masks in the text atlas', async (count) => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  const palette = Array.from({ length: count }, (_, i) => ({
    offset: i / (count - 1),
    color: i === 0 ? '#f00' : '#00f'
  }));
  jest
    .mocked(toGlyphRenderConfig)
    .mockReturnValue({
      font: { size: 72, fonts: [] },
      fill: { type: 1, gradient: { type: 0, angle: 0, palette } }
    } as never);
  const glyph = { letter: 'A', width: 4, height: 4, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 };
  jest.mocked(getFontGlyphs).mockReturnValue({ canvas: whiteMask(4), glyphs: new Map([['A', glyph]]) } as never);
  const level = { outputFont: { size: 72 }, layout: {}, glyphList: [glyph] } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  expect(glyphLayers(result.levels[0].glyphList[0])).toHaveLength(count);
  expect([...result.tints.get(CompositeGlyphEffect.Fill)!.values()]).toEqual([
    ...Array(count - 1).fill(0x0000ffff),
    0xff0000ff
  ]);
});
test('composite pattern fill sends its basic mask to Rust', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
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
  const tile = createCanvas(1, 1);
  tile.getContext('2d').fillStyle = '#f00';
  tile.getContext('2d').fillRect(0, 0, 1, 1);
  jest
    .mocked(toGlyphRenderConfig)
    .mockReturnValue({
      font: { size: 72, fonts: [] },
      fill: { type: 2, patternImage: tile, patternTexture: { repetition: 'repeat', scale: 1 } }
    } as never);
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
  const fillLayer = glyphLayers(result.levels[0].glyphList[0]).find(
    (layer) => layer.effect === CompositeGlyphEffect.Fill
  )!;
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(fillLayer.sprite)).toBeUndefined();
  const atlasPixel = (
    result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ).getImageData(fillLayer.x, fillLayer.y, 1, 1).data;
  expect(atlasPixel).toEqual(new Uint8ClampedArray([255, 0, 0, 255]));
});

async function queueImage(
  source: ReturnType<typeof whiteMask>,
  settings: Omit<import('@snowb/export-core/glyph-build-request').GlyphLevelBuildSettings, 'basic'> = {}
) {
  const builder = jest.requireActual<typeof import('@snowb/export-core/glyph-build-request')>(
    '@snowb/export-core/glyph-build-request'
  );
  const { width, height } = source;
  const pixels = new Uint8Array(source.getContext('2d').getImageData(0, 0, width, height).data);
  const basic = packGlyphPixels({ width, height, pixels });
  const binary = settings.gradient?.imageOverlay
    ? await builder.createGlyphFromSettings({ glyphId: 0, basic, gradient: settings.gradient })
    : await builder.createCompositeGlyphFromSettings(0, [{ basic, ...settings }], 'image');
  jest.mocked(getImageGlyphPreview).mockResolvedValueOnce({ canvas: source as never, padding: 0, binary });
  return binary;
}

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
  await queueImage(source);
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({} as never);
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
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = createCanvas(2, 2);
  source.getContext('2d').fillStyle = '#ef0000';
  source.getContext('2d').fillRect(0, 0, 2, 2);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 0 }
    ] as never);
  await queueImage(source);
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({} as never);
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
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({ fill: { type: 0, color: 'rgba(255,0,0,0.5)' } } as never);
  const previewBinary = await queueImage(source, {
    gradient: { kind: 0, angle: 0, imageOverlay: true, stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 128]) }] }
  });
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
  expect(result.imagePreviews[0].get('★')).toBe(previewBinary);
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(layers[1].sprite)).toBeUndefined();
  const display = createCanvas(1, 1).getContext('2d');
  for (const layer of layers) display.drawImage(result.atlas as never, layer.x, layer.y, 1, 1, 0, 0, 1, 1);
  const [red, , blue, alpha] = display.getImageData(0, 0, 1, 1).data;
  expect(red).toBeGreaterThan(120);
  expect(blue).toBeGreaterThan(120);
  expect(alpha).toBe(255);
});

test('an image gradient reuses the preview binary as one colored overlay', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = whiteMask(1);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 1 }
    ] as never);
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({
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
  const binary = await queueImage(source, {
    gradient: {
      kind: 0,
      angle: 0,
      imageOverlay: true,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: '★', width: 1, height: 1 }],
    packCanvases: []
  } as unknown as ExportProjectData;

  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72);

  expect(result.imagePreviews[0].get('★')).toBe(binary);
  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
  const layers = glyphLayers(result.levels[0].glyphList[0]);
  expect(layers.map((layer) => layer.effect)).toEqual([CompositeGlyphEffect.Image, CompositeGlyphEffect.Fill]);
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(layers[1].sprite)).toBeUndefined();

  jest.mocked(getImageGlyphPreview).mockRejectedValueOnce(new Error('Invalid paint'));
  await expect(buildCompositAtlases([level], [createGlyphGroup('Latin', '★')], 72)).rejects.toThrow('Invalid paint');
  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
});

test('each font size receives its own image sprite', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const source = whiteMask(2);
  jest
    .mocked(getGlyphList)
    .mockReturnValue([
      { type: 'image', letter: '★', selected: true, rawSource: source, scale: 1, effectFlags: 0 }
    ] as never);
  await queueImage(source);
  await queueImage(whiteMask(4));
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({} as never);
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
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    font: { size: 72, fonts: [] },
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
    0x00ff00ff, 0x0000ffff, 0xff0000ff
  ]);
  expect(layers.every((layer) => layer.effect === CompositeGlyphEffect.Fill)).toBe(true);
  expect([layers[0].xOffset, layers[0].yOffset]).toEqual([0, 0]);
  expect(new Set(layers.map((layer) => layer.sprite)).size).toBe(3);
});

test('a larger gradient family waits for mask rendering before packing', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  const letters = Array.from('ABCDEFGHIJKLMNOP');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest.mocked(toGlyphRenderConfig).mockReturnValue({
    font: { size: 72, fonts: [] },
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
  jest
    .mocked(toGlyphRenderConfig)
    .mockReturnValue({
      font: { size: 72, fonts: [] },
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
  const level = {
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    glyphList: [{ letter: 'A', width: 4, height: 4, trimOffsetLeft: 0, trimOffsetTop: 0 }],
    packCanvases: []
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72);
  expect(result.textPreviews[0].has('A')).toBe(true);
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
    [
      expect.objectContaining({
        gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 255]) }] }
      })
    ],
    'textMask'
  );
  expect(result.tints.get(CompositeGlyphEffect.Fill)?.get(layers[1].sprite)).toBe(0xff0000ff);
});

test('text shadow blur uses a Rust-generated white mask', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest
    .mocked(toGlyphRenderConfig)
    .mockReturnValue({
      font: { size: 72, fonts: [] },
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
  await queueImage(source, {
    outline: { width: 1, color: new Uint8Array([0, 0, 255, 255]) },
    shadow: { blur: 0, offsetX: 0, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
  });
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({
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
  await queueImage(source, { shadow: { blur: 1, offsetX: 2, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) } });
  jest.mocked(scaleGlyphEffectStyle).mockReturnValue({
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
  const shadow = glyphLayers(result.levels[0].glyphList[0]).find(
    (layer) => layer.effect === CompositeGlyphEffect.Shadow
  )!;
  expect(shadow.width).toBe(10);
  expect(shadow.xOffset).toBe(-1);
});

function enableTextCompositor() {
  return jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>('@snowb/export-core/compositor-wasm');
}
test('Rust outlines pathless text from one basic raster, keeps a filled interior and draws before the fill', async () => {
  const { buildCompositAtlases } = await import('../BitmapFontDetails/editor/file/export/buildCompositAtlases');
  jest.mocked(getGlyphList).mockReturnValue([]);
  jest.mocked(createStyleConfig).mockReturnValue({} as never);
  jest
    .mocked(toGlyphRenderConfig)
    .mockReturnValue({
      font: { size: 72, fonts: [] },
      fill: { type: 0, color: '#f00' },
      stroke: { type: 0, color: '#00f', width: 1, strokeType: 0 }
    } as never);
  jest.mocked(getFontGlyphs).mockImplementation((_, config, options) => {
    // A six-pixel glyph with a one-pixel Canvas cell margin, before Rust trimming.
    expect(options?.rawCells).toBe(true);
    const canvas = createCanvas(8, 8);
    const ctx = canvas.getContext('2d');
    expect(config.stroke).toBeUndefined();
    if (config.fill.color === 'rgba(255,255,255,1)') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(1, 1, 6, 6);
    }
    return {
      canvas,
      glyphs: new Map([
        ['A', { letter: 'A', width: 8, height: 8, canvasX: 0, canvasY: 0, trimOffsetLeft: 1, trimOffsetTop: 1 }]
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
  expect([outline.width, outline.height]).toEqual([8, 8]);
  const baked = await buildCompositAtlases([level], [createGlyphGroup('Latin', 'A')], 72, true);
  expect(baked.levels[0].glyphList[0]).toMatchObject({
    width: 8,
    height: 8,
    trimOffsetLeft: 1,
    trimOffsetTop: 1
  });
  expect(level.glyphList[0].width).toBe(6);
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
  jest.mocked(resolveGlyphFont).mockReturnValueOnce(adapted);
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
  expect(result.levels[0].glyphList[0]).toMatchObject({
    width: 11,
    height: 11,
    trimOffsetLeft: -2,
    trimOffsetTop: -3
  });
  expect([stroke.xOffset, stroke.yOffset]).toEqual([0, 0]);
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
  jest
    .mocked(toGlyphRenderConfig)
    .mockReturnValue({ font: { size: 72, fonts: [] }, fill: { type: 0, color: '#ff0000' } } as never);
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
  jest.mocked(packCompositePage).mockClear();
  const result = await buildCompositAtlases(levels, groups, 16, true);
  expect(packCompositePage).not.toHaveBeenCalled();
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

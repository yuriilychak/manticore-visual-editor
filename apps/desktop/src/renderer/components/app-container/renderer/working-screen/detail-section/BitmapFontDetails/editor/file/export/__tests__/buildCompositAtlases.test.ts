import { afterEach, expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';
import { getCompositeGlyphLayer } from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { getGlyphList } from '../../../store/legend/glyphStore';
import { scaleImageEffectStyle } from '../../../store/legend/imageGlyphEffects';

import { blurMask, buildCompositAtlases, innerShadowMask } from '../buildCompositAtlases';
import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('src/store/legend/actions/packingActions', () => ({
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn(() => ({}))
}));
jest.mock('@snowb/export-core/compositor-wasm', () => ({ getCompositeGlyphLayer: jest.fn() }));
jest.mock('@snowb/export-core/glyph-build-request', () => ({ createCompositeGlyphFromSettings: jest.fn() }));
jest.mock('src/store/legend/glyphStore', () => ({
  getGlyphList: jest.fn(() => [{ letter: 'A', type: 'image', rawSource: {}, scale: 1, effectFlags: 4 }])
}));
jest.mock('src/store/legend/projectStore', () => ({ projectStore$: { current: { text: { get: jest.fn() } } } }));
jest.mock('src/store/legend/stores/styleStore', () => ({ styleStore$: { style: { get: jest.fn(() => ({})) } } }));
jest.mock('src/store/legend/imageGlyphEffects', () => ({
  IMAGE_FILL: 1,
  IMAGE_STROKE: 2,
  IMAGE_SHADOW: 4,
  IMAGE_INNER_SHADOW: 8,
  scaleImageBicubic: jest.fn(async () => new FakeCanvas(1, 1, [80, 90, 100, 255])),
  scaleImageEffectStyle: jest.fn(() => ({ shadow: { blur: 1, offsetX: 0, offsetY: 0, color: '#ff0000' } }))
}));
jest.mock('src/store/legend/imageGlyphWorker', () => ({ renderImageGlyphEffectsAsync: jest.fn() }));
jest.mock('../packGlyphRectangles', () => ({ packGlyphRectangles: jest.fn() }));

class FakeCanvas {
  readonly pixels: Uint8ClampedArray;

  constructor(
    readonly width: number,
    readonly height: number,
    pixel: number[] = [0, 0, 0, 0]
  ) {
    this.pixels = new Uint8ClampedArray(width * height * 4);
    this.pixels.set(pixel);
  }

  getContext() {
    const pixels = this.pixels;
    return {
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      drawImage(source: FakeCanvas) {
        pixels.set(source.pixels);
      },
      fillRect() {
        const color = this.fillStyle === 'rgba(255,255,255,1)' ? 255 : 0;
        for (let index = 0; index < pixels.length; index += 4) {
          pixels[index] = color;
          pixels[index + 1] = color;
          pixels[index + 2] = color;
        }
      },
      getImageData() {
        return { data: pixels };
      },
      createImageData(width: number, height: number) {
        return { data: new Uint8ClampedArray(width * height * 4) };
      },
      putImageData(image: { data: Uint8ClampedArray }) {
        pixels.set(image.data);
      }
    };
  }
}

const originalOffscreenCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
afterEach(() => {
  if (originalOffscreenCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalOffscreenCanvas);
  else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  jest.clearAllMocks();
});

test.each([0, 1])('image shadow atlas stores a white tint mask with blur %i', async (blur) => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  if (blur) {
    jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([43]));
    const pixels = new Uint8Array(7 * 7 * 4);
    pixels.set([255, 255, 255, 255], (3 * 7 + 3) * 4);
    jest.mocked(getCompositeGlyphLayer).mockResolvedValue(packGlyphPixels({ width: 7, height: 7, pixels }));
  }
  jest
    .mocked(scaleImageEffectStyle)
    .mockReturnValue({ shadow: { blur, offsetX: 0, offsetY: 0, color: '#ff0000' } } as never);
  jest.mocked(packGlyphRectangles).mockImplementation(async (rectangles) => ({
    atlases: [new FakeCanvas(1, 1) as unknown as OffscreenCanvas],
    placed: rectangles.map((rectangle) => ({ ...rectangle, x: 0, y: 0 })),
    largest: 1
  }));
  const level = {
    glyphList: [{ letter: 'A', width: 1, height: 1 }],
    style: { font: { size: 1 } },
    layout: {}
  } as unknown as ExportProjectData;
  const result = await buildCompositAtlases([level], [{ name: 'main', text: 'A' }] as never, 1);
  const shadow = result.composites[0][0].effects.get(CompositeGlyphEffect.Shadow)![0].layer;
  const source = jest.mocked(packGlyphRectangles).mock.calls[0][0][shadow.sprite].source as { pixels: Uint8Array };
  expect(source.pixels.slice(blur ? (3 * 7 + 3) * 4 : 0, blur ? (3 * 7 + 3) * 4 + 4 : 4)).toEqual(
    new Uint8Array([255, 255, 255, 255])
  );
  expect(result.tints.get(CompositeGlyphEffect.Shadow)?.get(shadow.sprite)).toBe(0xff0000ff);
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledTimes(blur ? 1 : 0);
  if (blur) expect(getCompositeGlyphLayer).toHaveBeenCalledWith(new Uint8Array([43]), 0, 'shadow');
});

test('image stroke atlas uses the filled outline from the glyph binary', async () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest
    .mocked(getGlyphList)
    .mockReturnValueOnce([{ letter: 'A', type: 'image', rawSource: {}, scale: 1, effectFlags: 2 }] as never);
  jest.mocked(scaleImageEffectStyle).mockReturnValueOnce({
    stroke: { type: 0, width: 1, color: '#00ff00' }
  } as never);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([44]));
  const outlinePixels = new Uint8Array(3 * 3 * 4).fill(255);
  jest.mocked(getCompositeGlyphLayer).mockResolvedValue(
    packGlyphPixels({
      width: 3,
      height: 3,
      pixels: outlinePixels
    })
  );
  jest.mocked(packGlyphRectangles).mockImplementation(async (rectangles) => ({
    atlases: [new FakeCanvas(3, 3) as unknown as OffscreenCanvas],
    placed: rectangles.map((rectangle) => ({ ...rectangle, x: 0, y: 0 })),
    largest: 3
  }));
  const level = {
    glyphList: [{ letter: 'A', width: 3, height: 3 }],
    style: { font: { size: 1 } },
    layout: {}
  } as unknown as ExportProjectData;

  const result = await buildCompositAtlases([level], [{ name: 'main', text: 'A' }] as never, 1);

  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      {
        basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([80, 90, 100, 255]) }),
        outline: { width: 1, color: new Uint8Array([0, 0, 0, 255]) }
      }
    ],
    'image'
  );
  expect(getCompositeGlyphLayer).toHaveBeenCalledWith(new Uint8Array([44]), 0, 'outline');
  const stroke = result.composites[0][0].effects.get(CompositeGlyphEffect.Stroke)![0].layer;
  const source = jest.mocked(packGlyphRectangles).mock.calls[0][0][stroke.sprite].source as { pixels: Uint8Array };
  expect(source.pixels).toEqual(outlinePixels);
  expect(result.tints.get(CompositeGlyphEffect.Stroke)?.get(stroke.sprite)).toBe(0x00ff00ff);
});

test('inner shadow uses the generated composite glyph mask', async () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const mask = new FakeCanvas(1, 1, [255, 255, 255, 128]);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([42]));
  jest
    .mocked(getCompositeGlyphLayer)
    .mockResolvedValue(packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 64]) }));

  const result = await innerShadowMask(mask as unknown as OffscreenCanvas, 2, 1, -1);

  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      {
        basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(mask.pixels) }),
        innerShadow: { blur: 2, offsetX: 1, offsetY: -1, color: new Uint8Array([0, 0, 0, 255]) }
      }
    ],
    'text'
  );
  expect(getCompositeGlyphLayer).toHaveBeenCalledWith(new Uint8Array([42]), 0, 'innerShadow');
  expect(result.getContext('2d')?.getImageData(0, 0, 1, 1).data).toEqual(new Uint8ClampedArray([255, 255, 255, 64]));
});

test('blurred shadow uses the generated untinted composite mask', async () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const mask = new FakeCanvas(1, 1, [255, 255, 255, 128]);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([43]));
  const shadowPixels = new Uint8Array(7 * 7 * 4);
  shadowPixels.set([255, 255, 255, 128], (3 * 7 + 3) * 4);
  jest.mocked(getCompositeGlyphLayer).mockResolvedValue(packGlyphPixels({ width: 7, height: 7, pixels: shadowPixels }));

  const result = await blurMask(mask as unknown as OffscreenCanvas, 1);

  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      {
        basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(mask.pixels) }),
        shadow: { blur: 1, offsetX: 0, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
      }
    ],
    'text'
  );
  expect(getCompositeGlyphLayer).toHaveBeenCalledWith(new Uint8Array([43]), 0, 'shadow');
  expect(result.width).toBe(7);
  expect(result.height).toBe(7);
  expect(result.getContext('2d')?.getImageData(0, 0, 7, 7).data).toEqual(new Uint8ClampedArray(shadowPixels));
});

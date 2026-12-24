import { afterEach, expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';
import {
  getCompositeGlyphDrawLayers,
  getCompositeGlyphInnerShadowDescriptor,
  getCompositeGlyphLayer,
  getCompositeGlyphOutlineDescriptor,
  getCompositeGlyphShadowDescriptor
} from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { getGlyphList } from '../../../store/legend/glyphStore';
import { scaleImageEffectStyle } from '../../../store/legend/imageGlyphEffects';
import { renderImageGlyphEffectsAsync } from '../../../store/legend/imageGlyphWorker';

import { blurMask, buildCompositAtlases, innerShadowMask } from '../buildCompositAtlases';
import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('src/store/legend/actions/packingActions', () => ({
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn(() => ({}))
}));
jest.mock('@snowb/export-core/compositor-wasm', () => ({
  getCompositeGlyphDrawLayers: jest.fn(),
  getCompositeGlyphLayer: jest.fn(),
  getCompositeGlyphInnerShadowDescriptor: jest.fn(),
  getCompositeGlyphOutlineDescriptor: jest.fn(),
  getCompositeGlyphShadowDescriptor: jest.fn()
}));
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
jest.mock('src/store/legend/imageGlyphWorker', () => ({ renderImageGlyphEffectsAsync: jest.fn(async () => ({})) }));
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
  jest
    .mocked(renderImageGlyphEffectsAsync)
    .mockReset()
    .mockResolvedValue({ binary: undefined } as never);
});

test.each([0, 1])('image shadow atlas stores a white tint mask with blur %i', async (blur) => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([43]));
  const width = blur ? 7 : 1;
  const pixels = new Uint8Array(width * width * 4);
  pixels.set([255, 255, 255, 255], blur ? (3 * 7 + 3) * 4 : 0);
  jest.mocked(getCompositeGlyphShadowDescriptor).mockResolvedValue({
    xOffset: 0.25 - 3 * blur,
    yOffset: -0.5 - 3 * blur,
    tint: 0xff0000ff,
    blend: 'source-over',
    pixels: packGlyphPixels({ width, height: width, pixels })
  });
  jest
    .mocked(scaleImageEffectStyle)
    .mockReturnValue({ shadow: { blur, offsetX: 0.25, offsetY: -0.5, color: '#ff0000' } } as never);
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
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledTimes(1);
  expect(getCompositeGlyphShadowDescriptor).toHaveBeenCalledWith(new Uint8Array([43]), 0);
  expect(shadow.xOffset).toBe(0.25 - 3 * blur);
  expect(shadow.yOffset).toBe(-0.5 - 3 * blur);
});

test.each([false, true])('image stroke atlas uses the outline descriptor (preview reuse %s)', async (reuse) => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest
    .mocked(getGlyphList)
    .mockReturnValueOnce([{ letter: 'A', type: 'image', rawSource: {}, scale: 1, effectFlags: 2 }] as never);
  jest.mocked(scaleImageEffectStyle).mockReturnValueOnce({
    stroke: { type: 0, width: 1, color: '#00ff00' }
  } as never);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([44]));
  if (reuse) jest.mocked(renderImageGlyphEffectsAsync).mockResolvedValue({ binary: new Uint8Array([46]) } as never);
  const outlinePixels = new Uint8Array(3 * 3 * 4).fill(255);
  jest.mocked(getCompositeGlyphOutlineDescriptor).mockResolvedValue({
    xOffset: -1,
    yOffset: -1,
    tint: 0x12345678,
    blend: 'source-over',
    pixels: packGlyphPixels({ width: 3, height: 3, pixels: outlinePixels })
  });
  if (reuse) {
    const basic = {
      kind: 'basic' as const,
      index: 0,
      tint: 0,
      intrinsicColor: true,
      xOffset: 0,
      yOffset: 0,
      pixels: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([80, 90, 100, 255]) })
    };
    const effect = {
      kind: 'outline' as const,
      index: 0,
      tint: 0x12345678,
      intrinsicColor: false,
      xOffset: -1,
      yOffset: -1,
      pixels: packGlyphPixels({ width: 3, height: 3, pixels: outlinePixels })
    };
    jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([effect, basic]);
  }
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

  if (reuse) {
    expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
    expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(new Uint8Array([46]), 0);
    expect(getCompositeGlyphOutlineDescriptor).not.toHaveBeenCalled();
  } else {
    expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
      0,
      [
        {
          basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([80, 90, 100, 255]) }),
          outline: { width: 1, color: new Uint8Array([0, 255, 0, 255]) }
        }
      ],
      'image'
    );
    expect(getCompositeGlyphOutlineDescriptor).toHaveBeenCalledWith(new Uint8Array([44]), 0);
  }
  const stroke = result.composites[0][0].effects.get(CompositeGlyphEffect.Stroke)![0].layer;
  const source = jest.mocked(packGlyphRectangles).mock.calls[0][0][stroke.sprite].source as { pixels: Uint8Array };
  expect(source.pixels).toEqual(outlinePixels);
  expect(result.tints.get(CompositeGlyphEffect.Stroke)?.get(stroke.sprite)).toBe(0x12345678);
  expect(stroke.xOffset).toBe(0);
  expect(stroke.yOffset).toBe(0);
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

test.each([false, true])('image inner shadow atlas uses the binary descriptor (preview reuse %s)', async (reuse) => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest
    .mocked(getGlyphList)
    .mockReturnValueOnce([{ letter: 'A', type: 'image', rawSource: {}, scale: 1, effectFlags: 8 }] as never);
  jest.mocked(scaleImageEffectStyle).mockReturnValueOnce({
    innerShadow: { blur: 2, offsetX: 1, offsetY: -1, color: '#ff0000' }
  } as never);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([45]));
  if (reuse) jest.mocked(renderImageGlyphEffectsAsync).mockResolvedValue({ binary: new Uint8Array([46]) } as never);
  const pixels = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 64]) });
  jest.mocked(getCompositeGlyphInnerShadowDescriptor).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    tint: 0x12345678,
    blend: 'source-over',
    pixels
  });
  if (reuse) {
    const basic = {
      kind: 'basic' as const,
      index: 0,
      tint: 0,
      intrinsicColor: true,
      xOffset: 0,
      yOffset: 0,
      pixels: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([80, 90, 100, 255]) })
    };
    const effect = {
      kind: 'innerShadow' as const,
      index: 0,
      tint: 0x12345678,
      intrinsicColor: false,
      xOffset: 0,
      yOffset: 0,
      pixels: pixels
    };
    jest.mocked(getCompositeGlyphDrawLayers).mockResolvedValueOnce([basic, effect]);
  }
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

  if (reuse) {
    expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
    expect(getCompositeGlyphDrawLayers).toHaveBeenCalledWith(new Uint8Array([46]), 0);
    expect(getCompositeGlyphInnerShadowDescriptor).not.toHaveBeenCalled();
  } else {
    expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
      0,
      [
        {
          basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) }),
          innerShadow: { blur: 2, offsetX: 1, offsetY: -1, color: new Uint8Array([255, 0, 0, 255]) }
        }
      ],
      'text'
    );
    expect(getCompositeGlyphInnerShadowDescriptor).toHaveBeenCalledWith(new Uint8Array([45]), 0);
  }
  const layer = result.composites[0][0].effects.get(CompositeGlyphEffect.InnerShadow)![0].layer;
  const source = jest.mocked(packGlyphRectangles).mock.calls[0][0][layer.sprite].source as { pixels: Uint8Array };
  expect(source.pixels).toEqual(new Uint8Array([255, 255, 255, 64]));
  expect(result.tints.get(CompositeGlyphEffect.InnerShadow)?.get(layer.sprite)).toBe(0x12345678);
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

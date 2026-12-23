import { afterEach, expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';

import { createShadowMask, scaleImageEffectStyle } from '../../../store/legend/imageGlyphEffects';

import { buildCompositAtlases } from '../buildCompositAtlases';
import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('src/store/legend/actions/packingActions', () => ({
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn(() => ({}))
}));
jest.mock('@snowb/export-core/compositor-wasm', () => ({}));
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
  scaleImageEffectStyle: jest.fn(() => ({ shadow: { blur: 1, offsetX: 0, offsetY: 0, color: '#ff0000' } })),
  createShadowMask: jest.fn(() => Promise.resolve(new FakeCanvas(1, 1, [0, 0, 0, 255])))
}));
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
  expect(source.pixels).toEqual(new Uint8Array([255, 255, 255, 255]));
  expect(result.tints.get(CompositeGlyphEffect.Shadow)?.get(shadow.sprite)).toBe(0xff0000ff);
  expect(createShadowMask).toHaveBeenCalledTimes(blur ? 1 : 0);
});

import { afterEach, expect, jest, test } from '@jest/globals';
import { getCompositeGlyphPatternDescriptor } from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { renderPatternMask } from '../patternRaster';

jest.mock('@snowb/export-core/compositor-wasm', () => ({ getCompositeGlyphPatternDescriptor: jest.fn() }));
jest.mock('@snowb/export-core/glyph-build-request', () => ({ createCompositeGlyphFromSettings: jest.fn() }));

class FakeCanvas {
  readonly pixels: Uint8ClampedArray;

  constructor(
    readonly width: number,
    readonly height: number,
    pixels?: Uint8Array
  ) {
    this.pixels = new Uint8ClampedArray(width * height * 4);
    if (pixels) this.pixels.set(pixels);
  }

  getContext() {
    const pixels = this.pixels;
    return {
      drawImage(source: { pixels: Uint8Array }) {
        pixels.set(source.pixels);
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

test('pattern mask uses the generated composite glyph layer', async () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const mask = new FakeCanvas(1, 1, new Uint8Array([255, 255, 255, 128]));
  const patternPixels = new Uint8Array([20, 40, 60, 255]);
  const pattern = { width: 1, height: 1, pixels: patternPixels } as unknown as ImageBitmap;
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([42]));
  jest.mocked(getCompositeGlyphPatternDescriptor).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    tint: 0,
    blend: 'source-over',
    intrinsicColor: true,
    pixels: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([20, 40, 60, 128]) })
  });

  const result = await renderPatternMask(mask as unknown as OffscreenCanvas, pattern, 1.5, 'repeat-x');

  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    0,
    [
      {
        basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(mask.pixels) }),
        pattern: {
          scale: 1.5,
          repetition: 1,
          raster: packGlyphPixels({ width: 1, height: 1, pixels: patternPixels })
        }
      }
    ],
    'text'
  );
  expect(getCompositeGlyphPatternDescriptor).toHaveBeenCalledWith(new Uint8Array([42]), 0);
  expect(result.getContext('2d')?.getImageData(0, 0, 1, 1).data).toEqual(new Uint8ClampedArray([20, 40, 60, 128]));
});

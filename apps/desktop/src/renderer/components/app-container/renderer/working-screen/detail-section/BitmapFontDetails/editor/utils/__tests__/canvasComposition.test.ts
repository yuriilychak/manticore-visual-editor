import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { packAtlasPage } from '../canvasComposition';

const posted: unknown[] = [];
const workers: Array<{ onmessage: ((event: MessageEvent) => void) | null }> = [];
Object.defineProperty(globalThis, 'OffscreenCanvas', {
  configurable: true,
  value: class {
    constructor(width: number, height: number) {
      return createCanvas(width, height);
    }
  }
});

test('packed glyph pixels use little-endian dimensions and validate length', () => {
  const pixels = new Uint8Array(300 * 2 * 4);
  pixels[0] = 73;
  const packed = packGlyphPixels({ width: 300, height: 2, pixels });
  expect(Array.from(packed.subarray(0, 5))).toEqual([44, 1, 2, 0, 73]);
  expect(unpackGlyphPixels(packed)).toEqual({ width: 300, height: 2, pixels: packed.subarray(4) });
  expect(() => unpackGlyphPixels(packed.subarray(0, -1))).toThrow(RangeError);
});

jest.mock(
  '../../workers/CanvasComposition.worker?worker',
  () => ({
    __esModule: true,
    default: class {
      onmessage: ((event: MessageEvent) => void) | null = null;
      constructor() {
        workers.push(this);
      }
      postMessage(message: unknown) {
        posted.push(message);
      }
    }
  }),
  { virtual: true }
);

test('crops packed pixel sources and decodes the packed atlas reply', async () => {
  const source = {
    width: 3,
    height: 2,
    pixels: new Uint8Array([10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255, 50, 0, 0, 255, 60, 0, 0, 255])
  };
  const task = packAtlasPage([{ source, sourceX: 1, sourceY: 0, width: 2, height: 2 }]);
  expect(posted).toHaveLength(1);
  expect(posted[0]).toEqual({
    id: 1,
    sources: [new Uint8Array([2, 0, 2, 0, 20, 0, 0, 255, 30, 0, 0, 255, 50, 0, 0, 255, 60, 0, 0, 255])]
  });
  const atlasPixels = new Uint8Array(8 * 8 * 4);
  atlasPixels[(2 * 8 + 2) * 4] = 99;
  atlasPixels[(2 * 8 + 2) * 4 + 3] = 255;
  atlasPixels.set([111, 57, 128, 1]);
  workers[0].onmessage!({
    data: {
      id: 1,
      atlas: packGlyphPixels({ width: 8, height: 8, pixels: atlasPixels }),
      positions: [{ index: 0, x: 0, y: 0 }]
    }
  } as MessageEvent);
  const result = await task;
  expect(result.size).toBe(8);
  expect(result.pixels).toEqual(atlasPixels);
  expect(result.atlas.getContext('2d')!.getImageData(2, 2, 1, 1).data[0]).toBe(99);
});

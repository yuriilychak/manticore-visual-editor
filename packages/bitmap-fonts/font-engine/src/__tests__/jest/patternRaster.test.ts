import { afterEach, expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { PatternRaster } from '../../patternRaster';

const original = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'OffscreenCanvas', original);
  else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
});

test('pattern settings reuse decoded pixels across scale and repetition changes', () => {
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: createCanvas });
  const tile = createCanvas(1, 1);
  const ctx = tile.getContext('2d');
  ctx.fillStyle = 'rgb(20,40,60)';
  ctx.fillRect(0, 0, 1, 1);
  const pattern = tile as unknown as ImageBitmap;
  const patternRaster = new PatternRaster();
  const settings = patternRaster.settings(pattern, 1.5, 'repeat-x');
  expect(settings).toEqual({
    scale: 1.5,
    repetition: 1,
    raster: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([20, 40, 60, 255]) })
  });
  expect(patternRaster.settings(pattern, 2, 'no-repeat').raster).toBe(settings.raster);
  expect(new PatternRaster().settings(pattern, 1, 'repeat').raster).not.toBe(settings.raster);
  expect(() => patternRaster.settings(pattern, 1, 'invalid')).toThrow(RangeError);
});

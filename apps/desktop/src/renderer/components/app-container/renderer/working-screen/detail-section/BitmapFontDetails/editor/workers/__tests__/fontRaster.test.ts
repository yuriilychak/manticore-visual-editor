import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { getFontGlyphs } from '@snowb/font-renderer';

import { measure, rasterize } from '../fontRaster';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });

test('single-read worker masks and measurements match the Canvas renderer for a partial grid', async () => {
  const letters = Array.from('XAB OQ');
  const font = { size: 24, fonts: [], sharp: 0, lineHeight: 1, family: 'sans-serif' };
  const range = { start: 1, end: 5 };
  const reference = getFontGlyphs(
    letters,
    {
      font,
      fill: {
        type: 0,
        color: 'rgba(255,255,255,1)',
        gradient: { type: 0, angle: 0, palette: [] },
        patternTexture: { repetition: 'repeat', scale: 1 }
      }
    },
    range
  );
  const ctx = reference.canvas.getContext('2d')!;
  const reads = jest.spyOn(Object.getPrototypeOf(ctx), 'getImageData');
  try {
    const chunk = { letters, font, ...range };
    const { fills, glyphs } = await rasterize(chunk, true);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(glyphs).toEqual(reference.glyphs);
    expect(await measure(chunk)).toEqual(reference.glyphs);
    expect(reads).toHaveBeenCalledTimes(2);
    expect([...fills.keys()]).toEqual(['A', 'B', 'O']);
    for (const [letter, basic] of fills) {
      const { canvasX, canvasY, width, height } = reference.glyphs.get(letter)!;
      const expected = ctx.getImageData(canvasX, canvasY, width, height);
      expect(unpackGlyphPixels(basic)).toEqual({ width, height, pixels: new Uint8Array(expected.data) });
    }
  } finally {
    reads.mockRestore();
  }
});

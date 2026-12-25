import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { GlyphRenderBuilder } from '@snowb/font-renderer';
import { findAlphaBounds } from 'image-polygonizer/alpha-bounds';

import { measure, rasterize } from '../../fontRaster';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });

test('single-read worker masks and measurements match the Canvas renderer for a partial grid', async () => {
  const letters = Array.from('XAB OQ');
  const font = { size: 24, fonts: [], sharp: 0, lineHeight: 1, family: 'sans-serif' };
  const range = { start: 1, end: 5 };
  const reference = new GlyphRenderBuilder(letters, font, range).build();
  const ctx = reference.canvas.getContext('2d')!;
  // Independent Canvas bounds check for the Rust worker's single-read extraction.
  for (const glyph of reference.glyphs.values()) {
    const { canvasX, canvasY, width, height } = glyph;
    if (!width || !height) continue;
    const { data } = ctx.getImageData(canvasX, canvasY, width, height);
    const bounds = findAlphaBounds(data, width, { x: 0, y: 0, width, height });
    glyph.width = bounds.width;
    glyph.height = bounds.height;
    glyph.canvasX += bounds.x;
    glyph.canvasY += bounds.y;
    glyph.trimOffsetLeft -= bounds.x;
    glyph.trimOffsetTop -= bounds.y;
  }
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

test('an empty worker range skips canvas readback', async () => {
  const font = { size: 24, fonts: [], sharp: 0, lineHeight: 1, family: 'sans-serif' };
  const ctx = createCanvas(1, 1).getContext('2d');
  const reads = jest.spyOn(Object.getPrototypeOf(ctx), 'getImageData');
  try {
    const { glyphs, fills } = await rasterize({ letters: ['A'], start: 0, end: 0, font }, true);
    expect(glyphs.size).toBe(0);
    expect(fills.size).toBe(0);
    expect(reads).not.toHaveBeenCalled();
  } finally {
    reads.mockRestore();
  }
});

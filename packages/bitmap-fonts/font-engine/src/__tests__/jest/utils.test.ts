import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { GlyphRenderBuilder } from '@snowb/font-renderer';
import { findAlphaBounds } from 'image-polygonizer/alpha-bounds';

import { FontJobs } from '../../fontJobs';
import { characterChunks, packTint, rasterize } from '../../utils';

test('packs CSS tint colors into RGBA bytes', () => {
  expect(packTint('#f00')).toBe(0xff0000ff);
  expect(packTint('rgba(255,0,0,0.5)')).toBe(0xff000080);
  expect(packTint('#1234')).toBe(0x11223344);
  expect(packTint('transparent')).toBe(0);
});

test('normalizes CSS tints for Rust without rasterizing a swatch', () => {
  expect(packTint('rebeccapurple')).toBe(0x663399ff);
  expect(packTint('hsl(120 100% 50% / 50%)')).toBe(0x00ff0080);
  expect(packTint('rgb(0 128 255 / 20%)')).toBe(0x0080ff33);
  expect(() => packTint('var(--unknown)')).toThrow('Unsupported glyph tint');
  expect(() => packTint('not-a-color')).toThrow('Unsupported glyph tint');
});

test('balances Unicode scalars across slots and subdivides large canvases without reordering', () => {
  const letters = Array.from(' 𐊀abc');
  expect(characterChunks([], 24, 2)).toEqual([]);
  expect(characterChunks(letters, 24, 2)).toEqual([
    { letters, start: 0, end: 2 },
    { letters, start: 2, end: 5 }
  ]);
  const large = characterChunks(letters, 600, 2);
  expect(large).toHaveLength(5);
  expect(large.flatMap(({ letters, start, end }) => letters.slice(start, end))).toEqual(letters);
});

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
    const { fills, glyphs } = await rasterize(chunk, font, true);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(glyphs).toEqual(reference.glyphs);
    expect(await new FontJobs().measure(chunk)).toEqual(reference.glyphs);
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
    const { glyphs, fills } = await rasterize({ letters: ['A'], start: 0, end: 0 }, font, true);
    expect(glyphs.size).toBe(0);
    expect(fills.size).toBe(0);
    expect(reads).not.toHaveBeenCalled();
  } finally {
    reads.mockRestore();
  }
});

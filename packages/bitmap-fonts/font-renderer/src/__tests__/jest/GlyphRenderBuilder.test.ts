import { expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { FontkitFontAdapter } from '@snowb/font-core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { GlyphRenderBuilder } from '../../GlyphRenderBuilder';
import type { FontRenderConfig } from '../../types';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });

const font: FontRenderConfig = { size: 32, fonts: [], lineHeight: 1, sharp: 0, family: 'sans-serif' };

test('partial ranges preserve the full grid origin and emit only white coverage', () => {
  const letters = ['X', 'A', 'B'];
  const full = new GlyphRenderBuilder(letters, font).build();
  const partial = new GlyphRenderBuilder(letters, font, { start: 1, end: 2 }).build();
  expect([...partial.glyphs.keys()]).toEqual(['A']);
  expect(partial.glyphs.get('A')).toEqual(full.glyphs.get('A'));
  expect(partial.glyphs.get('A')).toMatchObject({ canvasX: 96, canvasY: 0, width: 96, height: 96 });
  const pixels = partial.canvas.getContext('2d')!.getImageData(96, 0, 96, 96).data;
  expect(pixels).toEqual(full.canvas.getContext('2d')!.getImageData(96, 0, 96, 96).data);
  const opaque = pixels.findIndex((alpha, i) => i % 4 === 3 && alpha === 255);
  expect(opaque).toBeGreaterThan(0);
  expect([...pixels.slice(opaque - 3, opaque)]).toEqual([255, 255, 255]);
});

test('each cell selects its own OpenType outline or Canvas fallback', () => {
  const path = resolve(
    __dirname,
    '../../../../../project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf'
  );
  const opentype = FontkitFontAdapter.create(readFileSync(path));
  expect(opentype.charToGlyphIndex('A')).toBe(0);
  const mixedFont = { ...font, fonts: [{ opentype }] };
  const letters = ['𐊀', 'A', '𐊁'];
  const mixed = new GlyphRenderBuilder(letters, mixedFont).build();
  const fallback = new GlyphRenderBuilder(letters, font, { start: 1, end: 2 }).build();
  expect(mixed.glyphs.get('A')).toEqual(fallback.glyphs.get('A'));
  for (const letter of ['𐊀', '𐊁']) {
    expect(opentype.charToGlyphIndex(letter)).not.toBe(0);
    expect(mixed.glyphs.get(letter)?.fontWidth).toBe(opentype.getAdvanceWidth(letter, font.size));
    expect(mixed.glyphs.get(letter)?.width).toBeGreaterThan(0);
  }
});

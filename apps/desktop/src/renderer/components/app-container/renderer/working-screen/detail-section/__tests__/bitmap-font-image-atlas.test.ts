import { afterEach, expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import type { ExportProjectData } from '@snowb/export-core';
import { createBasicGlyphBinary } from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { combineRetainedAtlases } from 'src/file/export/__tests__/atlas-fixture';

import { ATLAS_PADDING } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/atlas-limits';
import {
  createFontGlyph,
  getGlyphList,
  glyphStore$
} from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/glyph-store';
import { layoutStore$ } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/stores/layout-store';

import { createImageGlyph } from './image-glyph-fixture';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });

afterEach(() => {
  glyphStore$.imageGlyphs.set([]);
  glyphStore$.glyphs.set({});
});

test('enabled image glyphs are packed even when absent from font text', async () => {
  const enabled = { ...createImageGlyph('★'), selected: true, width: 20, height: 12 };
  const disabled = { ...createImageGlyph('☆'), selected: false, width: 20, height: 12 };
  glyphStore$.imageGlyphs.set([enabled, disabled]);
  glyphStore$.glyphs.A.set(createFontGlyph('A'));

  expect(getGlyphList('A').map((glyph) => glyph.letter)).toEqual(['A', '★']);
  expect(layoutStore$.layout.spacing.get()).toBe(1);
  const pixels = new Uint8Array(20 * 12 * 4).fill(255);
  const binary = await createBasicGlyphBinary(0, packGlyphPixels({ width: 20, height: 12, pixels }));
  const level = { glyphList: getGlyphList('A') } as unknown as ExportProjectData;
  const result = await combineRetainedAtlases([level], [], [new Map([['★', { binary, x: 0, y: 0 }]])]);
  const packed = result.levels[0].glyphList.find((glyph) => glyph.letter === '★')!;
  expect(packed).toMatchObject({ page: 0, width: 20, height: 12 });
  const start = ((packed.y + ATLAS_PADDING) * result.atlas.width + packed.x + ATLAS_PADDING) * 4;
  expect(result.atlasPixels[0].slice(start, start + 4)).toEqual(pixels.slice(0, 4));
  expect(result.atlasPixels[0][start - 1]).toBe(0);
});

import { combineRetainedAtlases } from '@bitmap-font/export/__tests__/atlas-fixture';
import { expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import type { ExportProjectData } from '@snowb/export-core';
import { createBasicGlyphBinary } from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { createGlyphGroup } from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/store/glyph-groups';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });
const groups = [createGlyphGroup('Latin', 'A '), { ...createGlyphGroup('Symbols', '★'), useOwnAtlas: true }];
const level = {
  layout: {},
  glyphList: [
    { letter: 'A', width: 1, height: 1 },
    { letter: '★', width: 1, height: 1 },
    { letter: ' ', width: 0, height: 0 }
  ]
} as unknown as ExportProjectData;
async function preview(red: number, id = 0) {
  const pixels = new Uint8Array(3 * 3 * 4);
  pixels.set([red, 30, 10, 255], 16);
  return { binary: await createBasicGlyphBinary(id, packGlyphPixels({ width: 3, height: 3, pixels })), x: 1, y: 1 };
}
test('crops each size from its own retained source and reuses the unchanged charset page', async () => {
  const inputs = await Promise.all(
    [20, 50].map(
      async (red) =>
        new Map([
          ['A', await preview(red, 65)],
          ['★', await preview(red + 10)]
        ])
    )
  );
  const first = await combineRetainedAtlases([level, level], groups, inputs);
  for (const [index, data] of first.levels.entries()) {
    for (const [page, glyph] of data.glyphList.slice(0, 2).entries()) {
      const context = (first.atlases[page] as OffscreenCanvas).getContext('2d')!;
      expect(glyph.page).toBe(page);
      expect(
        Array.from(context.getImageData(glyph.x + data.layout.padding, glyph.y + data.layout.padding, 1, 1).data)
      ).toEqual([20 + index * 30 + page * 10, 30, 10, 255]);
    }
  }
  inputs[1].set('★', await preview(90));
  const second = await combineRetainedAtlases([level, level], groups, inputs, {
    atlases: first.atlases,
    pages: new Set([0, 1])
  });
  expect(second.atlases[0]).toBe(first.atlases[0]);
  expect(second.atlases[1]).not.toBe(first.atlases[1]);
});
test('an empty primary charset gets a transparent page beside its populated side page', async () => {
  const result = await combineRetainedAtlases([{ ...level, glyphList: level.glyphList.slice(1) }], groups, [
    new Map([['★', await preview(210)]])
  ]);
  expect(result.atlasNames).toEqual(['Latin', 'Symbols']);
  expect(result.atlas.width).toBe(1);
  expect((result.atlas as OffscreenCanvas).getContext('2d')!.getImageData(0, 0, 1, 1).data[3]).toBe(0);
  expect(result.levels[0].glyphList[0].page).toBe(1);
});

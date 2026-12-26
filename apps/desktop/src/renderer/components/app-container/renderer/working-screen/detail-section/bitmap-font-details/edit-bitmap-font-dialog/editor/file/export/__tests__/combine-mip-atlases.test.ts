import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import type { ExportProjectData } from '@snowb/export-core';
import { packBakedGlyphLevels } from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { combineRetainedAtlases } from './atlas-fixture';

jest.mock('@snowb/export-core/compositor-wasm', () => ({ packBakedGlyphLevels: jest.fn() }));
Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });
const level = { layout: {}, glyphList: [{ letter: 'A', width: 1, height: 1 }] } as unknown as ExportProjectData;
const preview = { binary: new Uint8Array([42]), x: -1, y: 2 };
const previews = new Map([['A', preview]]);
const atlas = packGlyphPixels({ width: 8, height: 8, pixels: new Uint8Array(256) });
const placement = { xOffset: 0, yOffset: 0, glyphId: 65, level: 0, width: 1, height: 1, x: 2, y: 2 };
test('sends each level and its crop directly to the retained packer', async () => {
  jest.mocked(packBakedGlyphLevels).mockResolvedValueOnce({
    atlas,
    placementData: new Uint8Array(),
    placements: [{ ...placement, level: 1, x: 5 }, placement]
  });
  const result = await combineRetainedAtlases([level, level], [], [previews, previews]);
  expect(packBakedGlyphLevels).toHaveBeenCalledWith(
    [0, 1].map((level) => ({
      binary: preview.binary,
      previewGlyphId: 65,
      level,
      crop: { x: -1, y: 2, width: 1, height: 1 }
    }))
  );
  expect(result.levels.map((data) => data.glyphList[0].x + data.layout.padding)).toEqual([2, 5]);
});
test('keeps Unicode glyphs with matching low 16 bits distinct', async () => {
  const letter = String.fromCodePoint(0x10041);
  const glyphList = [...level.glyphList, { ...level.glyphList[0], letter }];
  jest.mocked(packBakedGlyphLevels).mockResolvedValueOnce({
    atlas,
    placementData: new Uint8Array(),
    placements: [{ ...placement, glyphId: 0x10041, x: 5 }, placement]
  });
  const result = await combineRetainedAtlases([{ ...level, glyphList }], [], [new Map(previews).set(letter, preview)]);
  expect(result.levels[0].glyphList.map(({ x }) => x)).toEqual([0, 3]);
});

test.each([
  [],
  [{ ...placement, x: 0 }],
  [{ ...placement, width: 2 }],
  [{ ...placement, glyphId: 66 }],
  [{ ...placement, level: 1 }],
  [{ ...placement, level: 256 }],
  [{ ...placement, glyphId: 0x1000041 }]
])('rejects malformed placement set %#', async (...placements) => {
  jest.mocked(packBakedGlyphLevels).mockResolvedValueOnce({ atlas, placementData: new Uint8Array(), placements });
  await expect(combineRetainedAtlases([level], [], [previews])).rejects.toThrow(/atlas/);
});
test('rejects incomplete and duplicate inputs', async () => {
  await expect(combineRetainedAtlases([level], [], [])).rejects.toThrow('Missing retained preview');
  await expect(
    combineRetainedAtlases([{ ...level, glyphList: [...level.glyphList, ...level.glyphList] }], [], [previews])
  ).rejects.toThrow('Duplicate');
});

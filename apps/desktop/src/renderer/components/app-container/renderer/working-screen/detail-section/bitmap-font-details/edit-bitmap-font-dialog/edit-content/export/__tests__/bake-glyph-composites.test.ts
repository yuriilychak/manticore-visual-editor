import { expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect } from '@snowb/export-core';
import { bakeCompositeGlyphs } from '@snowb/export-core/compositor-wasm';

import { bakeGlyphComposites } from './bake-glyph-composites';
import { GlyphComposite } from './glyph-composite';

jest.mock('@snowb/export-core/compositor-wasm', () => ({ bakeCompositeGlyphs: jest.fn() }));

test('sends ordered layers, tints, offsets, and levels to one Rust batch', async () => {
  const glyph = new GlyphComposite(1, 1, new Map([[CompositeGlyphEffect.Fill, new Map([[2, 0xff000080]])]]));
  glyph.add(
    CompositeGlyphEffect.Shadow,
    { sprite: 1, x: 0, y: 0, width: 1, height: 1, xOffset: -0.5, yOffset: 1 },
    new Uint8Array([1, 2, 3, 4])
  );
  glyph.add(
    CompositeGlyphEffect.Fill,
    { sprite: 2, x: 0, y: 0, width: 1, height: 1, xOffset: 0.5, yOffset: 0 },
    new Uint8Array([5, 6, 7, 8])
  );
  jest.mocked(bakeCompositeGlyphs).mockResolvedValue([new Uint8Array([9, 10, 11, 12]), new Uint8Array()]);

  const result = await bakeGlyphComposites([[glyph], [new GlyphComposite(0, 0)]]);

  expect(bakeCompositeGlyphs).toHaveBeenCalledWith([
    {
      width: 1,
      height: 1,
      layers: [
        { pixels: new Uint8Array([5, 6, 7, 8]), width: 1, height: 1, xOffset: 0.5, yOffset: 0, tint: 0xff000080 },
        { pixels: new Uint8Array([1, 2, 3, 4]), width: 1, height: 1, xOffset: -0.5, yOffset: 1, sampleShadow: true, tint: undefined }
      ]
    },
    { width: 0, height: 0, layers: [] }
  ]);
  expect(result).toEqual([[new Uint8Array([9, 10, 11, 12])], [new Uint8Array()]]);
});

import { CompositeGlyphEffect } from '@snowb/export-core';
import { bakeCompositeGlyphs, type CompositeBakeGlyph } from '@snowb/export-core/compositor-wasm';

import type { GlyphComposite } from './glyph-composite';

/** Exercise the batch baker against the previous desktop layer representation. */
export async function bakeGlyphComposites(levels: readonly (readonly GlyphComposite[])[]): Promise<Uint8Array[][]> {
  const inputs: CompositeBakeGlyph[] = levels.flatMap((glyphs) =>
    glyphs.map((glyph) => ({
      width: glyph.width,
      height: glyph.height,
      layers: [...glyph.effects].reverse().flatMap(([effect, layers]) =>
        [...layers].reverse().map(({ layer, pixels }) => ({
          pixels,
          width: layer.width,
          height: layer.height,
          xOffset: layer.xOffset,
          yOffset: layer.yOffset,
          ...(effect === CompositeGlyphEffect.Shadow ? { sampleShadow: true } : {}),
          tint: glyph.tints.get(effect)?.get(layer.sprite)
        }))
      )
    }))
  );
  const pixels = await bakeCompositeGlyphs(inputs);
  let index = 0;
  return levels.map((glyphs) => glyphs.map(() => pixels[index++]));
}

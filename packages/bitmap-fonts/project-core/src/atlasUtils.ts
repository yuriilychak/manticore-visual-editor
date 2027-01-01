import type { ExportProjectData } from '@snowb/export-core';
import { readAtlasDirectory } from '@snowb/export-core/atlasDirectory';
import type { ComposeFont } from '@snowb/export-core/compositor';
import { ATLAS_PADDING, getAtlasPageByLetter, type GlyphGroup } from '@snowb/export-core/glyphGroups';

import { Hash32 } from './Hash32';
import type { AtlasKeyInputs, StoredGlyphLayerCache } from './types';

export function atlasKeyInputs(base: ExportProjectData, groups: GlyphGroup[], baked: boolean): AtlasKeyInputs {
  const { size, top, alphabetic } = base.style.font;
  return {
    baked,
    groups,
    outputFont: base.outputFont,
    layout: base.layout,
    globalAdjustMetric: base.globalAdjustMetric,
    glyphs: base.glyphList,
    font: { size, top, alphabetic }
  };
}

// Outside the full unsigned 32-bit range, including zero.
export const RECOMPUTE_PLACEMENT = -1;

// Generation has glyph identities but no live coordinates. Reuse only the placement
// contribution and recompute the key from the current project settings.
export function packedAtlasKeys(input: AtlasKeyInputs, savedPlacementKey: number) {
  const placementKey = savedPlacementKey === RECOMPUTE_PLACEMENT ? Hash32.hashPlacement(input) : savedPlacementKey;
  return { key: Hash32.hashPackedAtlas(input, placementKey), placementKey };
}

export async function restoreAtlasDirectory(
  cache: StoredGlyphLayerCache,
  groups: GlyphGroup[],
  baked: boolean,
  compose?: ComposeFont
): Promise<StoredGlyphLayerCache> {
  const packed = cache.packed;
  const bytes = packed?.directory;
  const invalid = () => new Error('Invalid saved atlas placement directory');
  if (!packed || !bytes) throw invalid();
  const { mode, padding, pages, levelCount, glyphCount, readGlyph, tints } = await readAtlasDirectory(bytes, compose);
  if (
    mode !== Number(!baked) ||
    (!baked && padding !== ATLAS_PADDING) ||
    pages.length !== packed.pages.length ||
    levelCount !== cache.levels.length
  )
    throw invalid();
  for (const [index, page] of packed.pages.entries()) {
    const saved = pages[index];
    if (saved.width !== page.width || saved.height !== page.height || saved.length !== page.pixels.byteLength)
      throw invalid();
  }
  const pageByLetter = getAtlasPageByLetter(groups);
  const levels = cache.levels.map((level) => {
    if ((baked && level.layout.padding !== padding) || level.glyphs.length !== glyphCount) throw invalid();
    const glyphs = level.glyphs.map((glyph) => {
      const saved = readGlyph();
      const visible = Boolean(glyph.width && glyph.height);
      if (
        saved.letter !== glyph.letter ||
        saved.page !== (pageByLetter.get(glyph.letter) ?? 0) ||
        saved.page !== glyph.page ||
        saved.width !== (visible ? glyph.width : 0) ||
        saved.height !== (visible ? glyph.height : 0) ||
        saved.trimOffsetLeft !== Math.fround(glyph.trimOffsetLeft) ||
        saved.trimOffsetTop !== Math.fround(glyph.trimOffsetTop)
      )
        throw invalid();
      if (baked) {
        for (const [, layers] of saved.effects)
          for (const { x, y } of layers) if (glyph.x !== x - padding || glyph.y !== y - padding) throw invalid();
      }
      return { ...glyph, effects: baked ? [] : saved.effects };
    });
    return { ...level, glyphs };
  });
  return { ...cache, levels, tints: baked ? [] : Array.from(tints, ([effect, colors]) => [effect, [...colors]]) };
}

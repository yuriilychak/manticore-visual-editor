import type { ComposeFont } from '@snowb/export-core/compositor';

import { GlyphLayerCache } from './glyphLayerCache';
import type { PackedFamily, StoredEffect, StoredGlyphLayerCache, StoredLevel } from './types';

class GlyphLayerCacheFactory {
  from(data: StoredGlyphLayerCache | null | undefined, compose?: ComposeFont): GlyphLayerCache {
    if (!data) throw new Error('Open and save the bitmap font to create a current atlas snapshot.');
    return new GlyphLayerCache(data, compose);
  }

  /** Version 3 keeps the completed pages and editable glyphs without duplicating sprite rasters. */
  capture(family: PackedFamily, sizes: number[], compose?: ComposeFont): GlyphLayerCache {
    const levels = family.levels.map((level, levelIndex): StoredLevel => ({
      size: level.outputFont?.size ?? sizes[levelIndex],
      lineHeight: level.outputFont?.lineHeight ?? sizes[levelIndex],
      fontSize: level.style.font.size,
      fontTop: level.style.font.top,
      fontAlphabetic: level.style.font.alphabetic,
      glyphFontSizes: level.glyphFonts?.map((font) => font.size) ?? [],
      layout: { ...level.layout },
      globalAdjustMetric: { ...level.globalAdjustMetric },
      glyphs: level.glyphList.map(({ effects, ...glyph }) => ({
        ...glyph,
        effects: family.previewDirectory
          ? []
          : Array.from(
              effects ?? [],
              ([effect, layers]) => [effect, layers.map((layer) => layer.toObject())] as StoredEffect
            )
      }))
    }));
    return new GlyphLayerCache(
      {
        version: 3,
        sizes: [...sizes],
        levels,
        tints: family.previewDirectory ? [] : Array.from(family.tints, ([effect, colors]) => [effect, [...colors]])
      },
      compose
    );
  }
}

export const glyphLayerCache = new GlyphLayerCacheFactory();

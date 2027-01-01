import type { AdaptedFont } from '@snowb/font-core';

import type { FontRenderConfig } from './types';

/** Selects the same adapted outline used by the canvas glyph renderer. */
export function resolveGlyphFont(letter: string, font: FontRenderConfig): AdaptedFont | null {
  const variationSettings = font.variationSettings;
  const mainFontResource = font.fonts?.[0];
  const hasNonDefaultVariation =
    variationSettings &&
    Object.keys(variationSettings).length > 0 &&
    mainFontResource?.variationAxes?.some(
      (axis: { tag: string; defaultValue: number }) =>
        variationSettings[axis.tag] !== undefined && variationSettings[axis.tag] !== axis.defaultValue
    );

  if (!mainFontResource?.opentype || 'nativeId' in mainFontResource.opentype) return null;
  let activeOpentype = mainFontResource.opentype;
  if (hasNonDefaultVariation && variationSettings) activeOpentype = activeOpentype.getVariation(variationSettings);
  if (activeOpentype.charToGlyphIndex(letter) !== 0) return activeOpentype;
  for (let i = 1; i < (font.fonts?.length ?? 0); i++) {
    const fallback = font.fonts[i];
    if (!fallback.opentype || 'nativeId' in fallback.opentype) continue;
    let fallbackOpentype = fallback.opentype;
    if (hasNonDefaultVariation && variationSettings && fallback.variationAxes?.length)
      fallbackOpentype = fallbackOpentype.getVariation(variationSettings);
    if (fallbackOpentype.charToGlyphIndex(letter) !== 0) return fallbackOpentype;
  }
  return null;
}

type SpacedGlyph = {
  type?: 'text' | 'image'
  width: number
  fontWidth: number
  trimOffsetLeft: number
  adjustMetric: { xOffset: number }
}

/** Keep a shifted image's right edge clear of the following glyph. */
export function getGlyphBaseAdvance(glyph: SpacedGlyph): number {
  if (glyph.type !== 'image' || glyph.width <= 0) return glyph.fontWidth
  return Math.max(
    glyph.fontWidth,
    glyph.adjustMetric.xOffset - glyph.trimOffsetLeft + glyph.width,
  )
}

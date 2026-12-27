import type { glyphStore$ } from './glyph-store';

// A queued measurement or pack still belongs to the next preview revision.
// Building the previous revision here would briefly clear the canvas spinners.
export function glyphRenderStage(packing: typeof glyphStore$.packing) {
  if (packing.isRenderingGlyphs.get() || packing.pendingImages.get() > 0) return 'renderingGlyphs';
  if (packing.stylePending.get()) return 'applyingChanges';
  if (packing.packScheduled.get()) return 'buildingPreview';
  return null;
}

export function isGlyphRenderPending(packing: typeof glyphStore$.packing): boolean {
  return glyphRenderStage(packing) !== null;
}

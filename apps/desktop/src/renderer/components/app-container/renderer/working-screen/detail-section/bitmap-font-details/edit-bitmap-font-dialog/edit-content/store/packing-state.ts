import type { glyphStore$ } from './glyph-store';

// A queued measurement or pack still belongs to the next preview revision.
// Building the previous revision here would briefly clear the canvas spinners.
export function isGlyphRenderPending(packing: typeof glyphStore$.packing): boolean {
  return (
    packing.stylePending.get() ||
    packing.pendingImages.get() > 0 ||
    packing.isRenderingGlyphs.get() ||
    packing.packScheduled.get()
  );
}

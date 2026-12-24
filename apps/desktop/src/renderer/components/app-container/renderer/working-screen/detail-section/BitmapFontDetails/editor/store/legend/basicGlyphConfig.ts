import type { GlyphRenderConfig } from '@snowb/font-renderer';

// Measurement and export must rasterize the same coverage before Rust builds effects.
export function basicGlyphConfig({ font, fill }: GlyphRenderConfig): GlyphRenderConfig {
  return { font, fill: { ...fill, type: 0, color: 'rgba(255,255,255,1)' } };
}

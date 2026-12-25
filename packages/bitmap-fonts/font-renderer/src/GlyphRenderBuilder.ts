import { GlyphBuilder } from './GlyphBuilder';
import type { GlyphItem } from './GlyphItem';
import type { FontRenderConfig, GlyphInfo, GlyphRenderOptions } from './types';

export class GlyphRenderBuilder {
  constructor(
    private readonly text: string[],
    private readonly font: FontRenderConfig,
    private readonly options: GlyphRenderOptions = {}
  ) {}

  build(): GlyphInfo {
    const { text, font } = this;
    const { start = 0, end = text.length } = this.options;
    // Keep the full grid origin for partial worker ranges. Moving a cell changes antialiasing.
    const columns = Math.max(1, Math.ceil(Math.sqrt(text.length)));
    const padding = font.size;
    const width = font.size + 2 * padding;
    const height = Math.ceil(font.size) + 2 * padding;
    const canvas = new OffscreenCanvas(width * columns, height * Math.ceil(text.length / columns));
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
    if (!ctx) throw new Error('Failed to create CanvasRenderingContext2D');
    ctx.fillStyle = '#fff';
    const glyphs = new Map<string, GlyphItem>();
    for (let i = start; i < end; i++) {
      const x = (i % columns) * width;
      const y = Math.floor(i / columns) * height;
      const letter = text[i];
      const glyph = new GlyphBuilder(letter, font, ctx, x + padding, y + padding).build();
      glyphs.set(letter, glyph);
      if (!glyph.visible) continue;
      glyph.canvasX = x;
      glyph.canvasY = y;
      glyph.width = width;
      glyph.height = height;
      glyph.trimOffsetLeft += padding;
      glyph.trimOffsetTop += padding;
    }
    return { canvas, glyphs };
  }
}

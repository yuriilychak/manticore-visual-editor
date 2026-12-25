import {
  type AdaptedFont,
  applyCanvasVariationSettings,
  type Canvas2DContext,
  createCanvasFontString,
  ctxDoPath,
  measureTextSize,
  pathDoSharp,
  variationSettingsToCssProps
} from '@snowb/font-core';

import { resolveGlyphFont } from './glyphRenderHelper';
import { GlyphItem } from './GlyphItem';
import type { FontRenderConfig } from './types';

export class GlyphBuilder {
  constructor(
    private readonly letter: string,
    private readonly font: FontRenderConfig,
    private readonly ctx: Canvas2DContext,
    private readonly x: number,
    private readonly y: number
  ) {}

  build(): GlyphItem {
    const opentype = resolveGlyphFont(this.letter, this.font);
    return opentype ? this.#renderOpentype(opentype) : this.#renderFallback();
  }

  #renderOpentype(opentype: AdaptedFont): GlyphItem {
    const { letter, font, ctx } = this;
    const glyph = opentype.charToGlyph(letter);
    const scale = font.size / opentype.unitsPerEm;
    const baseline = Math.ceil(opentype.ascender * scale);

    const path = glyph.getPath(0, baseline, font.size);
    pathDoSharp(path, font.sharp);
    const boundingBox = path.getBoundingBox();

    const fontWidth = opentype.getAdvanceWidth(letter, font.size);
    const fontHeight = (opentype.ascender - opentype.descender) * scale;

    const trimOffsetTop = Math.round(boundingBox.y1) * -1;
    const trimOffsetLeft = Math.round(boundingBox.x1) * -1;

    const letterSize = new GlyphItem({
      letter,
      width: Math.ceil(boundingBox.x2) - Math.floor(boundingBox.x1),
      height: Math.ceil(boundingBox.y2) - Math.floor(boundingBox.y1),
      fontWidth,
      fontHeight,
      trimOffsetTop,
      trimOffsetLeft
    });

    if (!letterSize.visible) {
      return letterSize;
    }

    ctx.translate(this.x + letterSize.trimOffsetLeft, this.y + letterSize.trimOffsetTop);
    ctxDoPath(ctx, path.commands);
    ctx.fill();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return letterSize;
  }

  #renderFallback(): GlyphItem {
    const { letter, font, ctx } = this;
    const variationSettings = font.variationSettings;
    const cssProps = variationSettingsToCssProps(variationSettings);
    const hasVariation = variationSettings && Object.keys(variationSettings).length > 0;

    const letterSize = new GlyphItem(
      measureTextSize(letter, {
        fontSize: font.size,
        fontFamily: font.family,
        fontWeight: cssProps.fontWeight,
        fontStyle: cssProps.fontStyle,
        variationSettings,
        fontStretch: cssProps.fontStretch
      })
    );

    if (!letterSize.visible) {
      return letterSize;
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = createCanvasFontString({
      fontSize: font.size,
      fontFamily: font.family,
      fontWeight: cssProps.fontWeight,
      fontStyle: cssProps.fontStyle
    });

    // Apply all variation axes + fontStretch AFTER ctx.font (which resets them)
    if (hasVariation) {
      applyCanvasVariationSettings(ctx, variationSettings, cssProps.fontStretch);
    }

    ctx.fillText(letter, this.x + letterSize.trimOffsetLeft, this.y + letterSize.trimOffsetTop);
    if (hasVariation) applyCanvasVariationSettings(ctx, {});
    return letterSize;
  }
}

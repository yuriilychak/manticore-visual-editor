import type { GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import { MAX_GRADIENT_STOPS } from '@snowb/export-core/packed-glyph-pixels';

import { FillType, GradientType } from './enums';
import type { FillRenderConfig, GlyphRenderConfig, Resources, StrokeRenderConfig } from './types';
import { packTint } from './utils';

export class TextGlyphBuilder {
  readonly #resources: Resources;

  constructor(resources: Resources) {
    this.#resources = resources;
  }

  async build(letters: string[], config: GlyphRenderConfig) {
    const { prepareFont, characterChunks, textRecords, pool } = this.#resources;
    const { fill, shadow, innerShadow } = config;
    const outline = this.#outline(config.stroke);
    const settings = {
      ...(outline && { outline }),
      gradient: fill.type === FillType.IMAGE ? undefined : TextGlyphBuilder.#gradient(fill),
      pattern: this.#pattern(fill, 'fill'),
      shadow: shadow && { ...shadow, color: TextGlyphBuilder.#tintBytes(shadow.color) },
      innerShadow: innerShadow && { ...innerShadow, color: TextGlyphBuilder.#tintBytes(innerShadow.color) }
    };
    const stroke = config.stroke && {
      width: config.stroke.width,
      strokeType: config.stroke.strokeType,
      lineCap: config.stroke.lineCap,
      lineJoin: config.stroke.lineJoin
    };
    const font = await prepareFont(config.font);
    const style = { font, stroke, settings };
    return textRecords.render(characterChunks(letters, font.size), style, async (chunk) => {
      const records = await pool.run('text', { ...chunk, ...style });
      return new Map(records.map((record) => [record.letter, record]));
    });
  }

  #outline(stroke?: StrokeRenderConfig): NonNullable<GlyphLevelBuildSettings['outline']> | null {
    return stroke && stroke.width > 0
      ? {
          width: stroke.width,
          color: stroke.type === FillType.SOLID ? TextGlyphBuilder.#tintBytes(stroke.color) : new Uint8Array(4),
          gradient: stroke.type === FillType.GRADIENT ? TextGlyphBuilder.#gradient(stroke) : undefined,
          pattern: this.#pattern(stroke, 'stroke')
        }
      : null;
  }

  #pattern(fill: FillRenderConfig, target: 'fill' | 'stroke') {
    if (fill.type !== FillType.IMAGE) return;
    const image = fill.patternImage ?? this.#resources.getPatternImage(target);
    return this.#resources.patternRaster.settings(image, fill.patternTexture.scale, fill.patternTexture.repetition);
  }

  static #tintBytes(value: string) {
    const color = packTint(value);
    return new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]);
  }

  static #gradient(fill: FillRenderConfig): NonNullable<GlyphLevelBuildSettings['gradient']> {
    const { type, angle, palette } =
      fill.type === FillType.SOLID
        ? { type: GradientType.LINEAR as const, angle: 0, palette: [{ offset: 0, color: fill.color }] }
        : fill.gradient;
    if (
      (type !== GradientType.LINEAR && type !== GradientType.RADIAL) ||
      !Number.isFinite(angle) ||
      palette.length < 1 ||
      palette.length > MAX_GRADIENT_STOPS ||
      palette.some(
        (stop, index) =>
          !Number.isFinite(stop.offset) ||
          stop.offset < 0 ||
          stop.offset > 1 ||
          (index > 0 && stop.offset < palette[index - 1].offset)
      )
    )
      throw new RangeError('Invalid glyph gradient');
    const stops = palette.map((stop) => ({ offset: stop.offset, color: TextGlyphBuilder.#tintBytes(stop.color) }));
    return { kind: type, angle, stops };
  }
}

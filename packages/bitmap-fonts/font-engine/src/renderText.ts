import type { GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import { MAX_GRADIENT_STOPS } from '@snowb/export-core/packed-glyph-pixels';

import { packTint } from './packedTint';
import type { FillRenderConfig, GlyphRenderConfig, Resources } from './types';

function tintBytes(value: string) {
  const color = packTint(value);
  return new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]);
}

function gradientSettings(fill: FillRenderConfig, solid: boolean): NonNullable<GlyphLevelBuildSettings['gradient']> {
  const { type, angle, palette } = solid
    ? { type: 0 as const, angle: 0, palette: [{ offset: 0, color: fill.color }] }
    : fill.gradient;
  if (
    (type !== 0 && type !== 1) ||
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
  const stops = palette.map((stop) => ({ offset: stop.offset, color: tintBytes(stop.color) }));
  return { kind: type, angle, stops };
}

export async function renderText(letters: string[], config: GlyphRenderConfig, resources: Resources) {
  const { patternSettings, getPatternImage, prepareFont, characterChunks, textRecords, pool } = resources;
  let outline: GlyphLevelBuildSettings['outline'];
  if (config.stroke && config.stroke.width > 0) {
    const stroke = config.stroke;
    const gradient = stroke.type === 1 ? gradientSettings(stroke, false) : undefined;

    outline = {
      width: stroke.width,
      color: stroke.type === 0 ? tintBytes(stroke.color) : new Uint8Array(4),
      gradient,
      pattern:
        stroke.type === 2
          ? patternSettings(
              stroke.patternImage ?? getPatternImage('stroke'),
              stroke.patternTexture.scale,
              stroke.patternTexture.repetition
            )
          : undefined
    };
  }
  const { fill, shadow, innerShadow } = config;
  const gradient = fill.type === 2 ? undefined : gradientSettings(fill, fill.type === 0);

  const pattern =
    fill.type === 2
      ? patternSettings(
          fill.patternImage ?? getPatternImage('fill'),
          fill.patternTexture.scale,
          fill.patternTexture.repetition
        )
      : undefined;

  const settings = {
    outline,
    gradient,
    pattern,
    shadow: shadow && { ...shadow, color: tintBytes(shadow.color) },
    innerShadow: innerShadow && { ...innerShadow, color: tintBytes(innerShadow.color) }
  };
  const stroke = config.stroke && {
    width: config.stroke.width,
    strokeType: config.stroke.strokeType,
    lineCap: config.stroke.lineCap,
    lineJoin: config.stroke.lineJoin
  };
  const font = await prepareFont(config.font);
  return textRecords.render(characterChunks(letters, font.size), { font, stroke, settings }, async (chunk) => {
    const records = await pool.run('text', { ...chunk, font, stroke, settings });
    return new Map(records.map((record) => [record.letter, record]));
  });
}

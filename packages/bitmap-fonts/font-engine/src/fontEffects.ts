import {
  encodeTextOutlineAutoRequest,
  getBakedGlyphPreview,
  getImageGlyphBounds,
  getTextGlyphBounds,
  rasterizeTextOutlineAuto,
  scaleImageRaster
} from '@snowb/export-core/compositor-wasm';
import {
  createCompositeGlyphFromSettings,
  createGlyphFromSettings,
  type GlyphBuildSettings,
  type GlyphLevelBuildSettings
} from '@snowb/export-core/glyph-build-request';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { pathDoSharp } from '@snowb/font-core';
import { type FontRenderConfig, resolveGlyphFont } from '@snowb/font-renderer';

import type { StrokeRenderConfig } from './contracts';
import { type CharacterChunk, rasterize } from './fontRaster';

type Stroke = Pick<StrokeRenderConfig, 'strokeType' | 'width' | 'lineCap' | 'lineJoin'>;
type TextChunk = CharacterChunk & { stroke?: Stroke; settings: Omit<GlyphLevelBuildSettings, 'basic' | 'textStroke'> };

async function vectorTextOutlineMask(letter: string, config: { font: FontRenderConfig; stroke?: Stroke }) {
  if (!config.stroke || config.stroke.strokeType !== 0 || config.stroke.width <= 0) return null;
  const font = resolveGlyphFont(letter, config.font);
  if (!font) return null;
  const baseline = Math.ceil((font.ascender * config.font.size) / font.unitsPerEm);
  const path = font.charToGlyph(letter).getPath(0, baseline, config.font.size);
  pathDoSharp(path, config.font.sharp);
  const request = encodeTextOutlineAutoRequest({
    strokeWidth: config.stroke.width,
    lineCap: config.stroke.lineCap,
    lineJoin: config.stroke.lineJoin,
    commands: path.commands
  });
  return rasterizeTextOutlineAuto(request);
}

export async function text(chunk: TextChunk) {
  const { font, glyphs, fills } = await rasterize(chunk, true);
  const records = [];
  for (const letter of chunk.letters.slice(chunk.start, chunk.end)) {
    const basic = fills.get(letter);
    if (!basic) continue;
    const fill = glyphs.get(letter)!;
    const stroke = await vectorTextOutlineMask(letter, { font, stroke: chunk.stroke });
    const textStroke = stroke
      ? {
          fillTrimLeft: fill.trimOffsetLeft,
          fillTrimTop: fill.trimOffsetTop,
          trimOffsetLeft: stroke.trimOffsetLeft,
          trimOffsetTop: stroke.trimOffsetTop,
          pixels: stroke.pixels
        }
      : undefined;

    const binary = await createCompositeGlyphFromSettings(
      letter.codePointAt(0)!,
      [{ ...chunk.settings, basic, textStroke }],
      'textMask'
    );
    const bounds =
      chunk.stroke || chunk.settings.shadow
        ? await getTextGlyphBounds(binary, fill.trimOffsetLeft, fill.trimOffsetTop)
        : undefined;
    records.push({ letter, binary, bounds, fillLeft: fill.trimOffsetLeft, fillTop: fill.trimOffsetTop });
  }
  return records;
}

export async function image({
  source,
  scale,
  settings
}: {
  source: Uint8Array;
  scale: number;
  settings: Omit<GlyphBuildSettings, 'basic'>;
}) {
  const basic = scale === 1 ? source : await scaleImageRaster(source, scale);
  const { width, height, padding, canRetain } = await getImageGlyphBounds(
    unpackGlyphPixels(basic),
    settings.outline?.width ?? 0,
    settings.shadow ?? null
  );
  if (!canRetain) throw new RangeError('Image glyph exceeds the supported effect or 4096 × 4096 raster bounds');
  const binary = await createGlyphFromSettings({ ...settings, basic });
  const preview = await getBakedGlyphPreview(binary);
  return { ...preview, width, height, padding, binary };
}

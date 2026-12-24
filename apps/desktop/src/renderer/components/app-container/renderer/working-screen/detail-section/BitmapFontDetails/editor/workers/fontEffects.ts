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
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { pathDoSharp } from '@snowb/font-core';
import {
  type FontRenderConfig,
  type getFontGlyphs,
  resolveGlyphFont,
  type StrokeRenderConfig
} from '@snowb/font-renderer';

import { type CharacterChunk, rasterize } from './fontRaster';

type Stroke = Pick<StrokeRenderConfig, 'strokeType' | 'width' | 'lineCap' | 'lineJoin'>;
type TextChunk = CharacterChunk & { stroke?: Stroke; settings: Omit<GlyphLevelBuildSettings, 'basic' | 'textStroke'> };

function crop(source: OffscreenCanvas, x: number, y: number, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

function readMask(mask: OffscreenCanvas) {
  const source = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!source) throw new Error('Could not read composite gradient mask');
  return packGlyphPixels({
    width: mask.width,
    height: mask.height,
    pixels: new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data)
  });
}

function extractTextMask(letter: string, rendered: ReturnType<typeof getFontGlyphs>) {
  const glyph = rendered.glyphs.get(letter);
  if (!glyph || glyph.width <= 0 || glyph.height <= 0) return null;
  const canvas = crop(rendered.canvas, glyph.canvasX, glyph.canvasY, glyph.width, glyph.height);
  return { canvas, trimOffsetLeft: glyph.trimOffsetLeft, trimOffsetTop: glyph.trimOffsetTop };
}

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
  const { font, rendered } = rasterize(chunk);
  const records = [];
  for (const letter of chunk.letters.slice(chunk.start, chunk.end)) {
    const fill = extractTextMask(letter, rendered);
    if (!fill) continue;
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
      [{ ...chunk.settings, basic: readMask(fill.canvas), textStroke }],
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

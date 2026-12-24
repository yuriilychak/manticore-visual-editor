import { getBakedGlyphPreview, getImageGlyphBounds, scaleImageRaster } from '@snowb/export-core/compositor-wasm';
import { createGlyphFromSettings, type GlyphBuildSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { packTint } from 'src/file/export/packedTint';

import { patternSettings } from '../../utils/patternRaster';

import { getPatternImage } from './stores/styleSetterFactory';
import type { StyleData } from './stores/styleStore';
import type { CanvasSource } from './types';

export const IMAGE_FILL = 1;
export const IMAGE_STROKE = 2;
export const IMAGE_SHADOW = 4;
export const IMAGE_INNER_SHADOW = 8;

export function scaleImageEffectStyle(style: StyleData, ratio: number): StyleData {
  const scaleShadow = <T extends typeof style.shadow>(shadow: T): T =>
    shadow.scaleWithFont
      ? { ...shadow, blur: shadow.blur * ratio, offsetX: shadow.offsetX * ratio, offsetY: shadow.offsetY * ratio }
      : shadow;
  return {
    ...style,
    stroke: style.stroke.scaleWithFont ? { ...style.stroke, width: style.stroke.width * ratio } : style.stroke,
    shadow: scaleShadow(style.shadow),
    innerShadow: scaleShadow(style.innerShadow)
  };
}

async function scaledRaster(raw: CanvasSource, scale: number) {
  const context = raw.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) throw new Error('Could not read basic image pixels');
  const pixels = new Uint8Array(context.getImageData(0, 0, raw.width, raw.height).data);
  const basic = packGlyphPixels({ width: raw.width, height: raw.height, pixels });
  return scale === 1 ? basic : scaleImageRaster(basic, scale);
}

function displayRaster(packed: Uint8Array, width: number, height: number, x: number, y: number) {
  const raster = unpackGlyphPixels(packed);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not display image glyph');
  const data = context.createImageData(raster.width, raster.height);
  data.data.set(raster.pixels);
  context.putImageData(data, x, y);
  return canvas;
}

export async function scaleImageBicubic(raw: CanvasSource, scale: number): Promise<CanvasSource> {
  if (scale === 1) return raw;
  const packed = await scaledRaster(raw, scale);
  const { width, height } = unpackGlyphPixels(packed);
  return displayRaster(packed, width, height, 0, 0);
}

function tintBytes(value: string): Uint8Array {
  const color = packTint(value);
  return new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]);
}

function imageFillSettings(
  fill: StyleData['fill'] | StyleData['stroke'],
  pattern?: ImageBitmap | null,
  target: 'fill' | 'stroke' = 'fill'
): Pick<GlyphBuildSettings, 'gradient' | 'pattern'> {
  if (![0, 1, 2].includes(fill.type)) throw new RangeError('Invalid glyph paint type');
  if (fill.type === 2) {
    const { scale, repetition } = fill.patternTexture;
    return {
      pattern: {
        ...patternSettings(pattern ?? getPatternImage(target), scale, repetition),
        ...(target === 'fill' ? { imageOverlay: true } : {})
      }
    };
  }
  const { type, angle, palette } =
    fill.type === 0 ? { type: 0 as const, angle: 0, palette: [{ offset: 0, color: fill.color }] } : fill.gradient;
  return {
    gradient: {
      kind: type,
      angle,
      ...(target === 'fill' ? { imageOverlay: true } : {}),
      stops: palette.map(({ offset, color }) => ({ offset, color: tintBytes(color) }))
    }
  };
}

export async function buildImageGlyphPreview(
  raw: CanvasSource,
  flags: number,
  style: StyleData,
  scale = 1,
  patterns?: { fill: ImageBitmap | null; stroke: ImageBitmap | null }
) {
  if (!Number.isInteger(flags) || flags < 0 || flags > (IMAGE_FILL | IMAGE_SHADOW | IMAGE_STROKE | IMAGE_INNER_SHADOW))
    throw new RangeError('Invalid image glyph effect flags');
  const basic = await scaledRaster(raw, scale);
  const strokeWidth = flags & IMAGE_STROKE ? Math.max(0, style.stroke.width) : 0;
  const shadow = flags & IMAGE_SHADOW ? style.shadow : null;
  const inner = flags & IMAGE_INNER_SHADOW ? style.innerShadow : null;
  const { width, height, padding, strokePadding, canRetain } = await getImageGlyphBounds(
    unpackGlyphPixels(basic),
    strokeWidth,
    shadow
  );
  if (!canRetain) throw new RangeError('Image glyph exceeds the supported effect or 4096 × 4096 raster bounds');
  const stroke = strokePadding ? style.stroke : undefined;
  const binary = await createGlyphFromSettings({
    glyphId: 0,
    basic,
    ...(flags & IMAGE_FILL ? imageFillSettings(style.fill, patterns?.fill) : {}),
    outline: stroke
      ? {
          width: strokeWidth,
          color: stroke.type === 0 ? tintBytes(stroke.color) : new Uint8Array(4),
          ...(stroke.type === 0 ? {} : imageFillSettings(stroke, patterns?.stroke, 'stroke'))
        }
      : undefined,
    shadow: shadow
      ? {
          blur: shadow.blur,
          offsetX: shadow.offsetX,
          offsetY: shadow.offsetY,
          color: tintBytes(shadow.color),
          baseOnly: Boolean(stroke || flags & IMAGE_FILL)
        }
      : undefined,
    innerShadow: inner
      ? {
          blur: inner.blur,
          offsetX: inner.offsetX,
          offsetY: inner.offsetY,
          color: tintBytes(inner.color),
          ...(flags !== IMAGE_INNER_SHADOW ? { composed: true } : {})
        }
      : undefined
  });
  const preview = await getBakedGlyphPreview(binary);
  const canvas = displayRaster(preview.pixels, width, height, padding + preview.xOffset, padding + preview.yOffset);
  return { canvas, padding, binary };
}

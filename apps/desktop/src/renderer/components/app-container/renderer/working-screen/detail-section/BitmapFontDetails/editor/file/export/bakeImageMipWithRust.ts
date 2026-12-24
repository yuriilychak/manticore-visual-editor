import { getBakedGlyphPreview } from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings, type GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { IMAGE_FILL, IMAGE_SHADOW, IMAGE_STROKE } from '../../store/legend/imageGlyphEffects';
import type { StyleData } from '../../store/legend/stores/styleStore';

import { packTint } from './packedTint';

interface ImageMipInput {
  glyphId: number;
  level: number;
  source: { pixels: Uint8Array; width: number; height: number };
  width: number;
  height: number;
  x: number;
  y: number;
  flags: number;
  style: Pick<StyleData, 'fill' | 'stroke' | 'shadow'>;
  reference: Uint8Array;
}

export interface BakedImageMip {
  pixels: Uint8Array;
  binary: Uint8Array;
  cropX: number;
  cropY: number;
}

function colorBytes(value: string): Uint8Array {
  const color = packTint(value);
  return new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]);
}

/** Returns a Rust effect preview in the renderer's glyph bounds when it matches the existing bake. */
export async function bakeImageMipWithRust(input: ImageMipInput): Promise<BakedImageMip | null> {
  const { glyphId, level, source, width, height, x, y, flags, style, reference } = input;
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level >= 64 ||
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    source.width < 1 ||
    source.height < 1 ||
    source.width > 4096 ||
    source.height > 4096 ||
    source.pixels.length !== source.width * source.height * 4 ||
    width < 1 ||
    height < 1 ||
    width > 4096 ||
    height > 4096 ||
    reference.length !== width * height * 4 ||
    !Number.isInteger(x) ||
    !Number.isInteger(y)
  )
    return null;
  if (flags === 0 || (flags & ~(IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW)) !== 0) return null;
  let outline: { width: number; color: Uint8Array } | undefined;
  let shadow: { blur: number; offsetX: number; offsetY: number; color: Uint8Array } | undefined;
  let gradient: { kind: 0 | 1; angle: number; stops: Array<{ offset: number; color: Uint8Array }> } | undefined;
  try {
    if (
      flags & IMAGE_STROKE &&
      style.stroke.type === 0 &&
      Number.isFinite(style.stroke.width) &&
      style.stroke.width > 0 &&
      style.stroke.width <= 1024 &&
      source.width + Math.ceil(style.stroke.width) * 2 <= 4096 &&
      source.height + Math.ceil(style.stroke.width) * 2 <= 4096
    )
      outline = { width: style.stroke.width, color: colorBytes(style.stroke.color) };
    if (
      flags & IMAGE_SHADOW &&
      Number.isFinite(style.shadow.blur) &&
      style.shadow.blur >= 0 &&
      style.shadow.blur <= 1024 &&
      Number.isInteger(style.shadow.offsetX) &&
      Math.abs(style.shadow.offsetX) <= 2048 &&
      Number.isInteger(style.shadow.offsetY) &&
      Math.abs(style.shadow.offsetY) <= 2048 &&
      source.width + Math.ceil(Math.fround(Math.fround(style.shadow.blur) * 3)) * 2 <= 4096 &&
      source.height + Math.ceil(Math.fround(Math.fround(style.shadow.blur) * 3)) * 2 <= 4096
    )
      shadow = {
        blur: style.shadow.blur,
        offsetX: style.shadow.offsetX,
        offsetY: style.shadow.offsetY,
        color: colorBytes(style.shadow.color)
      };
    const fill = style.fill;
    if (
      flags & IMAGE_FILL &&
      fill.type === 1 &&
      (fill.gradient.type === 0 || fill.gradient.type === 1) &&
      Number.isFinite(fill.gradient.angle) &&
      fill.gradient.palette.length >= 1 &&
      fill.gradient.palette.length <= 16 &&
      fill.gradient.palette.every(
        (stop, index) =>
          Number.isFinite(stop.offset) &&
          stop.offset >= 0 &&
          stop.offset <= 1 &&
          (index === 0 || stop.offset > fill.gradient.palette[index - 1].offset)
      )
    )
      gradient = {
        kind: fill.gradient.type,
        angle: fill.gradient.angle,
        stops: fill.gradient.palette.map((stop) => ({ offset: stop.offset, color: colorBytes(stop.color) }))
      };
  } catch {
    return null;
  }
  if (
    Boolean(flags & IMAGE_STROKE) !== Boolean(outline) ||
    Boolean(flags & IMAGE_SHADOW) !== Boolean(shadow) ||
    Boolean(flags & IMAGE_FILL) !== Boolean(gradient)
  )
    return null;
  const raster = packGlyphPixels(source);
  const levels: GlyphLevelBuildSettings[] = Array.from({ length: level + 1 }, () => ({ basic: raster }));
  levels[level] = { basic: raster, outline, shadow, gradient };
  const effected = await createCompositeGlyphFromSettings(glyphId, levels, 'image');
  const preview = await getBakedGlyphPreview(effected, level);
  const baked = unpackGlyphPixels(preview.pixels);
  const output = new Uint8Array(reference.length);
  const originX = x + preview.xOffset;
  const originY = y + preview.yOffset;
  for (let row = 0; row < baked.height; row++) {
    const targetY = originY + row;
    if (targetY < 0 || targetY >= height) continue;
    for (let column = 0; column < baked.width; column++) {
      const targetX = originX + column;
      if (targetX < 0 || targetX >= width) continue;
      const sourceIndex = (row * baked.width + column) * 4;
      const targetIndex = (targetY * width + targetX) * 4;
      output.set(baked.pixels.subarray(sourceIndex, sourceIndex + 4), targetIndex);
    }
  }
  for (let index = 0; index < output.length; index += 4) {
    if (Math.abs(output[index + 3] - reference[index + 3]) > 2) return null;
    for (let channel = 0; channel < 3; channel++) {
      const actual = Math.round((output[index + channel] * output[index + 3]) / 255);
      const expected = Math.round((reference[index + channel] * reference[index + 3]) / 255);
      if (Math.abs(actual - expected) > 2) return null;
    }
  }
  return { pixels: output, binary: effected, cropX: x === 0 ? 0 : -x, cropY: y === 0 ? 0 : -y };
}

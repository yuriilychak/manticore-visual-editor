import { getCompositeGlyphPatternDescriptor } from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { type PackedGlyphPixels, packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import type { CanvasSource } from '../store/legend/types';

const patternPixels = new WeakMap<HTMLImageElement | ImageBitmap, PackedGlyphPixels>();

/** Decode the selected image at the UI boundary; Rust owns pattern sampling. */
export function rasterizePatternImage(source: HTMLImageElement | ImageBitmap | null): PackedGlyphPixels {
  if (!source) return packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(4) });
  const cached = patternPixels.get(source);
  if (cached) return cached;
  const width = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096)
    throw new RangeError('Invalid pattern image dimensions');
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not read pattern image');
  context.drawImage(source, 0, 0);
  const raster = packGlyphPixels({
    width,
    height,
    pixels: new Uint8Array(context.getImageData(0, 0, width, height).data)
  });
  patternPixels.set(source, raster);
  return raster;
}

export function patternSettings(pattern: HTMLImageElement | ImageBitmap | null, scale: number, repetition: string) {
  const modes = { repeat: 0, 'repeat-x': 1, 'repeat-y': 2, 'no-repeat': 3 } as const;
  if (!Object.hasOwn(modes, repetition)) throw new RangeError('Invalid pattern repetition');
  return { scale, repetition: modes[repetition as keyof typeof modes], raster: rasterizePatternImage(pattern) };
}

/** Build a retained pattern glyph from a basic mask and decoded image. */
export async function buildPatternLayerBinary(
  mask: CanvasSource,
  pattern: HTMLImageElement | ImageBitmap | null,
  scale: number,
  repetition: string
) {
  const source = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!source) throw new Error('Could not read pattern mask');
  return createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: mask.width,
          height: mask.height,
          pixels: new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data)
        }),
        pattern: patternSettings(pattern, scale, repetition)
      }
    ],
    'text'
  );
}

/** Build intrinsically colored pattern pixels and draw metadata from a basic mask. */
export async function buildPatternLayerDescriptor(
  mask: CanvasSource,
  pattern: HTMLImageElement | ImageBitmap | null,
  scale: number,
  repetition: string
) {
  return getCompositeGlyphPatternDescriptor(await buildPatternLayerBinary(mask, pattern, scale, repetition), 0);
}

/** Hand an untinted basic mask to Rust and draw its returned pattern pixels. */
export async function renderPatternMask(
  mask: CanvasSource,
  pattern: HTMLImageElement | ImageBitmap | null,
  scale: number,
  repetition: string
): Promise<OffscreenCanvas> {
  const result = unpackGlyphPixels((await buildPatternLayerDescriptor(mask, pattern, scale, repetition)).pixels);
  const canvas = new OffscreenCanvas(result.width, result.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not draw pattern mask');
  const image = context.createImageData(result.width, result.height);
  image.data.set(result.pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}

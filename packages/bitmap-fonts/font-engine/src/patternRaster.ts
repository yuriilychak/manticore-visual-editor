import { type PackedGlyphPixels, packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

export function createPatternSettings() {
  const patternPixels = new WeakMap<HTMLImageElement | ImageBitmap, PackedGlyphPixels>();

  /** Decode the selected image at the UI boundary; Rust owns pattern sampling. */
  function rasterizePatternImage(source: HTMLImageElement | ImageBitmap | null): PackedGlyphPixels {
    if (!source) return packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(4) });
    const cached = patternPixels.get(source);
    if (cached) return cached;
    const width = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const height = 'naturalHeight' in source ? source.naturalHeight : source.height;
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > 4096 ||
      height > 4096
    )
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

  return function patternSettings(pattern: HTMLImageElement | ImageBitmap | null, scale: number, repetition: string) {
    const modes = { repeat: 0, 'repeat-x': 1, 'repeat-y': 2, 'no-repeat': 3 } as const;
    if (!Object.hasOwn(modes, repetition)) throw new RangeError('Invalid pattern repetition');
    return { scale, repetition: modes[repetition as keyof typeof modes], raster: rasterizePatternImage(pattern) };
  };
}

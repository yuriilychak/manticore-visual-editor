export const MAX_GRADIENT_STOPS = 256;

export interface GlyphPixels {
  pixels: Uint8Array;
  width: number;
  height: number;
}

/** Four-byte little-endian width/height header followed by RGBA pixels. */
export type PackedGlyphPixels = Uint8Array;

export function packGlyphPixels(source: GlyphPixels): PackedGlyphPixels {
  const { width, height, pixels } = source;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 0 ||
    height < 0 ||
    width > 0xffff ||
    height > 0xffff ||
    pixels.length !== width * height * 4
  )
    throw new RangeError('Invalid glyph pixels');
  const packed = new Uint8Array(4 + pixels.length);
  packed[0] = width & 255;
  packed[1] = width >>> 8;
  packed[2] = height & 255;
  packed[3] = height >>> 8;
  packed.set(pixels, 4);
  return packed;
}

export function unpackGlyphPixels(packed: PackedGlyphPixels): GlyphPixels {
  if (packed.length < 4) throw new RangeError('Truncated glyph pixels');
  const width = packed[0] | (packed[1] << 8);
  const height = packed[2] | (packed[3] << 8);
  if (packed.length !== 4 + width * height * 4) throw new RangeError('Invalid glyph pixel length');
  return { width, height, pixels: packed.subarray(4) };
}

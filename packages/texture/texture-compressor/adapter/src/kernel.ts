import {
  dxt5_prepare,
  etc2_prepare,
  dxt5_compress_chunk,
  etc2_compress_chunk,
  premultiply_rgba,
  tex_finalize,
  tex_init
} from './wasm_glue';
import type { TextureCompressionFormat, TextureCompressionOptions, TextureCompressionResult } from './types';

export { initSync as initializeCompressor } from './wasm_glue';

const FORMAT_ID: Record<TextureCompressionFormat, number> = { etc2: 0, dxt5: 1 };

/** Return a separate compression buffer while preserving straight RGBA for PNG. */
export function premultiplyRgba(pixels: Uint8Array): Uint8Array {
  if (pixels.length % 4 !== 0) throw new Error('Expected complete RGBA pixels');
  return premultiply_rgba(pixels);
}

/** Run directly inside an existing atlas worker without creating child workers. */
export async function compressTexture(
  format: TextureCompressionFormat,
  options: TextureCompressionOptions,
  compressBlocks: (
    blocks: Uint8Array,
    blockSize: number,
    format: number,
    mask: boolean
  ) => Promise<Uint8Array> = async (blocks, _, id, mask) =>
    id === 0 ? etc2_compress_chunk(blocks) : dxt5_compress_chunk(blocks, mask)
): Promise<TextureCompressionResult> {
  validate(options);
  // Premultiplied RGB already carries coverage. ETC2's nomask and DXT5's
  // weigh_colour_by_alpha have opposite polarity. Preserve existing straight defaults.
  const premultiplied = options.alphaMode === 'premultiplied';
  const formatId = FORMAT_ID[format];
  tex_init(formatId);
  const prepared =
    format === 'etc2'
      ? etc2_prepare(
          options.pixels,
          options.width,
          options.height,
          options.retina ?? false,
          premultiplied || (options.ignoreAlphaMask ?? false)
        )
      : dxt5_prepare(options.pixels, options.width, options.height, options.ignoreAlphaMask ?? false);
  const view = new DataView(prepared.buffer, prepared.byteOffset, prepared.byteLength);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  const headerSize = format === 'etc2' ? 4 : 8;
  const blockSize = format === 'etc2' ? 80 : 64;
  const blocks = prepared.subarray(headerSize);
  if (blocks.byteLength % blockSize !== 0) throw new Error('Invalid compressor block data');

  const joined = await compressBlocks(
    blocks,
    blockSize,
    formatId,
    !premultiplied && (options.ignoreAlphaMask ?? false)
  );
  const finalized = tex_finalize(joined, width, height, formatId, options.debug ?? false);
  return parseFinalized(finalized, format, width, height, options.debug ?? false);
}

function validate({ pixels, width, height, alphaMode = 'straight' }: TextureCompressionOptions): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 65535 ||
    height > 65535
  )
    throw new Error('Texture dimensions must be integer values from 1 to 65535');
  if (pixels.byteLength !== width * height * 4)
    throw new Error('Texture pixels must contain exactly width × height × 4 RGBA bytes');
  if (alphaMode !== 'straight' && alphaMode !== 'premultiplied') throw new Error('Invalid texture alpha mode');
  if (alphaMode === 'premultiplied') {
    for (let i = 0; i < pixels.length; i += 4) {
      const alpha = pixels[i + 3];
      if (pixels[i] > alpha || pixels[i + 1] > alpha || pixels[i + 2] > alpha)
        throw new Error('Expected premultiplied RGBA input');
    }
  }
}

function parseFinalized(
  bytes: Uint8Array,
  format: TextureCompressionFormat,
  width: number,
  height: number,
  debug: boolean
): TextureCompressionResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(0, true);
  let offset = 4;
  const data = bytes.slice(offset, offset + length);
  offset += length;
  const metrics = {
    alphaPsnr: view.getFloat64(offset, true),
    alphaSsim: view.getFloat64(offset + 8, true),
    colorWeightedPsnr: view.getFloat64(offset + 16, true),
    colorWeightedSsim: view.getFloat64(offset + 24, true)
  };
  offset += 32;
  const result: TextureCompressionResult = { format, width, height, data, metrics };
  if (debug) {
    const debugWidth = view.getUint32(offset, true);
    const debugHeight = view.getUint32(offset + 4, true);
    if (debugWidth !== width || debugHeight !== height) throw new Error('Invalid compressor debug output dimensions');
    result.debugRgba = bytes.slice(offset + 8);
  }
  return result;
}

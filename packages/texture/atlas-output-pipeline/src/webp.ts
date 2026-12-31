import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import decoderBytes from '@jsquash/webp/codec/dec/webp_dec.wasm';
import createEncoder from '@jsquash/webp/codec/enc/webp_enc.js';
import encoderBytes from '@jsquash/webp/codec/enc/webp_enc.wasm';
import { defaultOptions } from '@jsquash/webp/meta.js';

import type { AtlasPage } from './index';

const CODECS = Promise.all([createEncoder({ wasmBinary: encoderBytes }), createDecoder({ wasmBinary: decoderBytes })]);

type Mode = 'sprite-webp' | 'font-webp';

// Bound every pixel and every small neighbourhood so empty space cannot mask a
// damaged glyph or sprite. With equal alpha the composited RGB difference is
// the same over black and white. Both inputs already contain premultiplied RGB.
function acceptable({ pixels, width, height }: AtlasPage, decoded: Uint8ClampedArray, mode: Mode) {
  const peak = mode === 'font-webp' ? 16 : 32;
  const rms = mode === 'font-webp' ? 4 : 8;
  for (let y = 0; y < height; y += 8) {
    for (let x = 0; x < width; x += 8) {
      let squared = 0,
        visible = 0;
      for (let row = y; row < Math.min(y + 8, height); row++) {
        for (let col = x; col < Math.min(x + 8, width); col++) {
          const offset = (row * width + col) * 4;
          const alpha = pixels[offset + 3];
          if (decoded[offset + 3] !== alpha) return false;
          if (alpha) visible++;
          for (let c = offset; c < offset + 3; c++) {
            // Lossy YUV conversion can introduce color even where alpha is zero.
            if (decoded[c] > alpha) return false;
            const delta = pixels[c] - decoded[c];
            if (Math.abs(delta) > peak) return false;
            squared += delta * delta;
          }
        }
      }
      if (squared > visible * 3 * rms * rms) return false;
    }
  }
  return true;
}

export async function encodeAdaptiveWebp(page: AtlasPage, mode: Mode) {
  const { width, height, pixels } = page;
  if (width > 16383 || height > 16383) throw new Error('WebP dimensions cannot exceed 16383');
  const [encoder, decoder] = await CODECS;
  const encode = (quality: number, lossless: number) => {
    const bytes = encoder.encode(pixels, width, height, {
      ...defaultOptions,
      quality,
      lossless,
      exact: 1,
      alpha_quality: 100
    });
    if (!bytes) throw new Error('WebP encoding failed');
    return bytes;
  };
  let best = encode(75, 1);
  for (const quality of [75, 85, 95]) {
    const candidate = encode(quality, 0);
    if (candidate.length >= best.length) continue;
    const decoded = decoder.decode(candidate);
    if (decoded?.width === width && decoded.height === height && acceptable(page, decoded.data, mode)) best = candidate;
  }
  return best;
}

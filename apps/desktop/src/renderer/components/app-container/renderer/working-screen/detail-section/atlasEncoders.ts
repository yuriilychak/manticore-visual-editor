import { encodeAtlasPng } from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import type { AtlasPage } from 'atlas-output-pipeline';
import type { TextureCompressor } from 'texture-compressor';

export function atlasEncoders(compressor: TextureCompressor) {
  return {
    encodePng: (page: AtlasPage) => encodeAtlasPng(packGlyphPixels(page)),
    compress: compressor.compress.bind(compressor)
  };
}

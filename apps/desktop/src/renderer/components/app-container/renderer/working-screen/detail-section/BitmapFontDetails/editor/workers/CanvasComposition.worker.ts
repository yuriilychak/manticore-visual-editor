import { packAndComposePixels } from '@snowb/export-core/compositor-wasm';
import type { PackedGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

interface Request {
  id: number;
  sources: PackedGlyphPixels[];
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, sources } = data;
  void packAndComposePixels(sources)
    .then((result) => {
      if (!result) throw new Error('Bitmap font glyphs cannot fit in one atlas');
      self.postMessage({ id, ...result }, { transfer: [result.atlas.buffer] });
    })
    .catch((error: unknown) => {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    });
};

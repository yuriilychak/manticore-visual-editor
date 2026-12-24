import { packAndComposePixels } from '@snowb/export-core/compositor-wasm';
import type { PackedGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { encodePreviewPlacements } from './previewAtlasBinary';

interface Request {
  id: number;
  sources: PackedGlyphPixels[];
  padding?: number;
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, sources, padding } = data;
  void packAndComposePixels(sources, padding ?? 2)
    .then((result) => {
      if (!result) throw new Error('Bitmap font glyphs cannot fit in one atlas');
      const placements = encodePreviewPlacements(result.positions);
      self.postMessage({ id, atlas: result.atlas, placements }, { transfer: [result.atlas.buffer, placements] });
    })
    .catch((error: unknown) => {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    });
};

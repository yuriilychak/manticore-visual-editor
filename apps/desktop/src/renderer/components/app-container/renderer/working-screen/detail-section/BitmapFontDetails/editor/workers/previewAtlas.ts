import { packGlyphPixels, type PackedGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import type { PackableRectangle } from 'maxrects-packer/rectangles';

import type { CanvasSource } from '../store/legend/types';
import type { GlyphDraw } from './previewAtlasBinary';

/** Convert current canvas glyph sources to binary RGBA at the Rust worker boundary. */
export function rasterizePreviewSources(
  rectangles: readonly PackableRectangle[],
  draws: readonly (GlyphDraw | null)[],
  padding: number,
  sources: readonly CanvasSource[]
): PackedGlyphPixels[] {
  if (rectangles.length !== draws.length || !Number.isInteger(padding) || padding < 0 || padding > 4096)
    throw new RangeError('Invalid preview glyph request.');
  return rectangles.map((rectangle, index) => {
    const pixelWidth = rectangle.width - padding * 2;
    const pixelHeight = rectangle.height - padding * 2;
    if (!Number.isInteger(pixelWidth) || !Number.isInteger(pixelHeight) ||
        pixelWidth < 1 || pixelHeight < 1)
      throw new Error('Invalid preview glyph bounds.');
    const draw = draws[index];
    if (!draw) return packGlyphPixels({ width: pixelWidth, height: pixelHeight,
      pixels: new Uint8Array(pixelWidth * pixelHeight * 4) });
    if (!Number.isInteger(draw.source) || draw.source < 0 || draw.source >= sources.length)
      throw new Error('Invalid preview source index.');
    const canvas = new OffscreenCanvas(pixelWidth, pixelHeight);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not rasterize preview glyph.');
    context.drawImage(sources[draw.source], draw.sx, draw.sy, draw.sw, draw.sh,
      0, 0, draw.dw, draw.dh);
    return packGlyphPixels({ width: pixelWidth, height: pixelHeight,
      pixels: new Uint8Array(context.getImageData(0, 0, pixelWidth, pixelHeight).data) });
  });
}

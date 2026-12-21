import { type PackableRectangle, tryPackAuto } from 'maxrects-packer/rectangles';

import { MAX_ATLAS_SIZE } from '../../store/legend/atlasLimits';
import type { CanvasSource } from '../../store/legend/types';
import { composeCanvas, type CompositionSource, type DrawCommand } from '../../utils/canvasComposition';

export interface GlyphAtlasRectangle extends PackableRectangle {
  page: number;
  source: CompositionSource;
  sourceX: number;
  sourceY: number;
  pixelWidth: number;
  pixelHeight: number;
  sourceWidth?: number;
  sourceHeight?: number;
  padding: number;
}

/** Pack either effect layers or baked glyphs with the same rectangle worker. */
export async function packGlyphRectangles<T extends GlyphAtlasRectangle>(
  rectangles: T[],
  names: string[],
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }
): Promise<{ atlases: CanvasSource[]; placed: T[]; largest: number }> {
  const pages = await Promise.all(
    names.map(async (name, page) => {
      const items = rectangles.filter((rectangle) => rectangle.page === page);
      const area = items.reduce((sum, item) => sum + item.width * item.height, 0);
      if (
        area > MAX_ATLAS_SIZE ** 2 ||
        items.some((item) => item.width > MAX_ATLAS_SIZE || item.height > MAX_ATLAS_SIZE)
      )
        throw new Error(`${name} glyphs cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`);
      const placed = items.length ? await tryPackAuto(items) : [];
      if (!placed) throw new Error(`${name} glyphs cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`);
      const side = Math.max(1, ...placed.map((item) => Math.max(item.x + item.width, item.y + item.height)));
      const size = 2 ** Math.ceil(Math.log2(side));
      if (size > MAX_ATLAS_SIZE)
        throw new Error(`${name} glyphs need a ${size} × ${size} px atlas, exceeding the ${MAX_ATLAS_SIZE} px limit.`);
      return { placed, size };
    })
  );
  const atlases = await Promise.all(
    pages.map(({ placed, size }, page) => {
      const previous = reuse?.pages.has(page) ? reuse.atlases[page] : undefined;
      if (previous && previous.width === size && previous.height === size) return previous;
      const sources: CompositionSource[] = [];
      const commands: DrawCommand[] = [];
      for (const rectangle of placed) {
        let source = sources.indexOf(rectangle.source);
        if (source < 0) {
          source = sources.length;
          sources.push(rectangle.source);
        }
        commands.push({
          source,
          sx: rectangle.sourceX,
          sy: rectangle.sourceY,
          sw: rectangle.sourceWidth ?? rectangle.pixelWidth,
          sh: rectangle.sourceHeight ?? rectangle.pixelHeight,
          dx: rectangle.x + rectangle.padding,
          dy: rectangle.y + rectangle.padding,
          dw: rectangle.pixelWidth,
          dh: rectangle.pixelHeight
        });
      }
      return composeCanvas(size, size, sources, commands, true);
    })
  );
  return {
    atlases,
    placed: pages.flatMap((page) => page.placed),
    largest: Math.max(...pages.map((page) => page.size))
  };
}

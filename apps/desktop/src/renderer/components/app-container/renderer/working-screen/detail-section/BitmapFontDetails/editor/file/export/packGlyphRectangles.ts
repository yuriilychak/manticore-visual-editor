import { ATLAS_PADDING, MAX_ATLAS_SIZE } from '../../store/legend/atlasLimits';
import type { CanvasSource } from '../../store/legend/types';
import { type CompositionSource, packAtlasPage } from '../../utils/canvasComposition';

export interface GlyphAtlasRectangle {
  width: number;
  height: number;
  x: number;
  y: number;
  page: number;
  source: CompositionSource;
  sourceX: number;
  sourceY: number;
  pixelWidth: number;
  pixelHeight: number;
}

/** Pack and compose each atlas page with one Rust call. */
export async function packGlyphRectangles<T extends GlyphAtlasRectangle>(
  rectangles: T[],
  names: string[],
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }
): Promise<{ atlasPixels: Uint8Array[]; atlases: CanvasSource[]; placed: T[]; largest: number }> {
  const pages = await Promise.all(
    names.map(async (name, page) => {
      const items = rectangles.filter((rectangle) => rectangle.page === page);
      const area = items.reduce((sum, item) => sum + item.width * item.height, 0);
      if (
        area > MAX_ATLAS_SIZE ** 2 ||
        items.some((item) => item.width > MAX_ATLAS_SIZE || item.height > MAX_ATLAS_SIZE)
      )
        throw new Error(`${name} glyphs cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`);
      if (
        items.some(
          (item) =>
            item.width !== item.pixelWidth + ATLAS_PADDING * 2 || item.height !== item.pixelHeight + ATLAS_PADDING * 2
        )
      )
        throw new Error(`${name} atlas glyph dimensions do not match their pixel sources.`);
      let result;
      try {
        result = await packAtlasPage(
          items.map((item) => ({
            source: item.source,
            sourceX: item.sourceX,
            sourceY: item.sourceY,
            width: item.pixelWidth,
            height: item.pixelHeight
          }))
        );
      } catch (error) {
        if (error instanceof Error && error.message.includes('cannot fit'))
          throw new Error(`${name} glyphs cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`);
        throw error;
      }
      const placed = result.positions.map(({ index, x, y }) => ({ ...items[index], x, y }));
      const previous = reuse?.pages.has(page) ? reuse.atlases[page] : undefined;
      const atlas =
        previous && previous.width === result.size && previous.height === result.size ? previous : result.atlas;
      return { placed, pixels: result.pixels, size: result.size, atlas };
    })
  );
  return {
    atlasPixels: pages.map((page) => page.pixels),
    atlases: pages.map((page) => page.atlas),
    placed: pages.flatMap((page) => page.placed),
    largest: Math.max(...pages.map((page) => page.size))
  };
}

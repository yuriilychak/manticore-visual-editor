import type { ExportProjectData } from '@snowb/export-core';
import { packBakedGlyphLevels } from '@snowb/export-core/compositor-wasm';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { ATLAS_PADDING } from '../../store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';

interface Placement {
  level: number;
  glyph: number;
  page: number;
  pixelWidth: number;
  pixelHeight: number;
}
type Reuse = { atlases: CanvasSource[]; pages: ReadonlySet<number> };

function finishBakedPage(
  packed: Awaited<ReturnType<typeof packBakedGlyphLevels>>,
  keyed: Map<string, Placement>,
  page: number,
  reuse?: Reuse
) {
  if (!packed) throw new Error('Font glyphs cannot fit in one 4096 × 4096 px atlas.');
  const { width, height, pixels } = unpackGlyphPixels(packed.atlas);
  if (width !== height) throw new Error('Expected a square baked atlas');
  const canvas = new OffscreenCanvas(width, width);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create baked atlas canvas');
  const image = context.createImageData(width, width);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  if (packed.placements.length !== keyed.size) throw new Error('Incomplete baked glyph level atlas');
  const placed = packed.placements.map((placement) => {
    const key = `${placement.level}:${placement.glyphId}`;
    const rectangle = keyed.get(key);
    if (
      !rectangle ||
      placement.width !== rectangle.pixelWidth ||
      placement.height !== rectangle.pixelHeight ||
      placement.x < ATLAS_PADDING ||
      placement.y < ATLAS_PADDING ||
      placement.x + placement.width + ATLAS_PADDING > width ||
      placement.y + placement.height + ATLAS_PADDING > width
    )
      throw new Error('Invalid baked glyph level atlas placement');
    keyed.delete(key);
    return { ...rectangle, x: placement.x - ATLAS_PADDING, y: placement.y - ATLAS_PADDING };
  });
  const previous = reuse?.pages.has(page) ? reuse.atlases[page] : undefined;
  return {
    atlas: previous && previous.width === width && previous.height === width ? previous : canvas,
    placed,
    pixels,
    largest: width
  };
}

export interface RetainedPreview {
  binary: Uint8Array;
  x: number;
  y: number;
}

/** Pack the retained baked sections when every visible glyph has one. */
export async function combineRetainedAtlases(
  levels: ExportProjectData[],
  groups: GlyphGroup[],
  previews: Map<string, RetainedPreview>[],
  reuse?: Reuse
) {
  const atlasNames = getAtlasNames(groups);
  const pageByLetter = getAtlasPageByLetter(groups);
  const pages = atlasNames.map(() => ({
    entries: [] as Parameters<typeof packBakedGlyphLevels>[0],
    keyed: new Map<string, Placement>()
  }));
  for (const [level, data] of levels.entries()) {
    for (const [glyph, { letter, width, height }] of data.glyphList.entries()) {
      if (!width || !height) continue;
      const preview = previews[level]?.get(letter);
      if (!preview) throw new Error(`Missing retained preview for ${letter} at level ${level}`);
      if (Array.from(letter).length !== 1) throw new Error('Expected a single Unicode scalar per glyph');
      const { binary, x, y } = preview;
      const previewGlyphId = letter.codePointAt(0)!;
      const page = pageByLetter.get(letter) ?? 0;
      const { entries, keyed } = pages[page];
      const key = `${level}:${previewGlyphId}`;
      if (keyed.has(key)) throw new Error('Duplicate retained glyph level');
      keyed.set(key, { level, glyph, page, pixelWidth: width, pixelHeight: height });
      entries.push({ binary, previewGlyphId, level, crop: { x: -x, y: -y, width, height } });
    }
  }
  const packed = await Promise.all(
    pages.map(async ({ entries, keyed }, page) =>
      finishBakedPage(await packBakedGlyphLevels(entries), keyed, page, reuse)
    )
  );
  return assembleLevels(
    levels,
    atlasNames,
    pageByLetter,
    packed.map((result) => result.atlas),
    packed.map((result) => result.pixels),
    packed.flatMap((result) => result.placed),
    Math.max(...packed.map((result) => result.largest))
  );
}

function assembleLevels(
  levels: ExportProjectData[],
  atlasNames: string[],
  pageByLetter: ReadonlyMap<string, number>,
  atlases: CanvasSource[],
  atlasPixels: Uint8Array[],
  placed: (Placement & { x: number; y: number })[],
  largest: number
) {
  const positions = new Map(
    placed.map(
      (rectangle) =>
        [`${rectangle.level}:${rectangle.glyph}`, { x: rectangle.x, y: rectangle.y, page: rectangle.page }] as const
    )
  );
  return {
    atlasPixels,
    atlas: atlases[0],
    atlases,
    atlasNames,
    levels: levels.map<ExportProjectData>((level, levelIndex) => ({
      ...level,
      glyphList: level.glyphList.map((glyph, glyphIndex) => {
        const position = positions.get(`${levelIndex}:${glyphIndex}`);
        return { ...glyph, ...position, page: position?.page ?? pageByLetter.get(glyph.letter) ?? 0 };
      }),
      layout: {
        ...level.layout,
        padding: ATLAS_PADDING,
        page: atlases.length,
        packWidth: largest,
        packHeight: largest
      },
      ui: { width: largest, height: largest },
      packCanvases: atlases
    }))
  };
}

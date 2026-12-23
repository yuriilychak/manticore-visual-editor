import type { ExportProjectData } from '@snowb/export-core';
import {
  createBasicGlyphBinaries,
  packBakedGlyphLevels,
  packBakedGlyphs,
  setMipImageGlyphEffects
} from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { ATLAS_PADDING } from '../../store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';
import type { PixelSource } from '../../utils/canvasComposition';

import type { BakedImageMip } from './bakeImageMipWithRust';
import { type GlyphAtlasRectangle, packGlyphRectangles } from './packGlyphRectangles';
import type { GlyphPixelSource } from './renderMipLevel';

interface GlyphRectangle extends GlyphAtlasRectangle {
  level: number;
  glyph: number;
}

async function packSingleBakedAtlas(
  rectangles: GlyphRectangle[],
  level: ExportProjectData,
  bakedPixels: ReadonlyMap<string, PixelSource> | undefined,
  page: number,
  reuse: { atlases: CanvasSource[]; pages: ReadonlySet<number> } | undefined
): Promise<{ atlases: CanvasSource[]; placed: GlyphRectangle[]; largest: number } | null> {
  if (!bakedPixels || rectangles.length === 0 || rectangles.some((rectangle) => rectangle.page !== page)) return null;
  const sources = rectangles.map((rectangle) => {
    const letter = level.glyphList[rectangle.glyph].letter;
    const source = bakedPixels.get(letter);
    const codePoints = Array.from(letter);
    return source &&
      source === rectangle.source &&
      source.width === rectangle.pixelWidth &&
      source.height === rectangle.pixelHeight &&
      codePoints.length === 1
      ? { rectangle, source, glyphId: codePoints[0].codePointAt(0)! }
      : null;
  });
  if (sources.some((source) => !source)) return null;
  const items = sources as Array<NonNullable<(typeof sources)[number]>>;
  if (new Set(items.map((item) => item.glyphId)).size !== items.length) return null;
  const binaries = await createBasicGlyphBinaries(
    items.map(({ source, glyphId }) => ({ glyphId, raster: packGlyphPixels(source) }))
  );
  const packed = await packBakedGlyphs(binaries);
  if (!packed) throw new Error('Font glyphs cannot fit in one 4096 × 4096 px atlas.');
  const { width, pixels } = unpackGlyphPixels(packed.atlas);
  const canvas = new OffscreenCanvas(width, width);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create baked atlas canvas');
  const image = context.createImageData(width, width);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  const byId = new Map(items.map((item) => [item.glyphId, item.rectangle]));
  const placed = packed.placements.map((placement) => {
    const rectangle = byId.get(placement.glyphId);
    if (!rectangle || placement.width !== rectangle.pixelWidth || placement.height !== rectangle.pixelHeight)
      throw new Error('Invalid baked glyph atlas placement');
    return { ...rectangle, x: placement.x - ATLAS_PADDING, y: placement.y - ATLAS_PADDING };
  });
  const previous = reuse?.pages.has(page) ? reuse.atlases[page] : undefined;
  return {
    atlases: [previous && previous.width === width && previous.height === width ? previous : canvas],
    placed,
    largest: width
  };
}

async function packMultiBakedAtlas(
  rectangles: GlyphRectangle[],
  levels: ExportProjectData[],
  bakedPixels: ReadonlyArray<ReadonlyMap<string, PixelSource>>,
  rawImageMips: ReadonlyArray<ReadonlyMap<string, BakedImageMip>>,
  page: number,
  reuse: { atlases: CanvasSource[]; pages: ReadonlySet<number> } | undefined
): Promise<{ atlases: CanvasSource[]; placed: GlyphRectangle[]; largest: number } | null> {
  if (
    rectangles.length === 0 ||
    rectangles.length > 32768 ||
    rectangles.some((rectangle) => rectangle.page !== page || rectangle.level > 0xffff)
  )
    return null;
  const items = rectangles.map((rectangle) => {
    const letter = levels[rectangle.level].glyphList[rectangle.glyph].letter;
    const source = bakedPixels[rectangle.level]?.get(letter);
    const codePoints = Array.from(letter);
    return source &&
      source === rectangle.source &&
      source.width === rectangle.pixelWidth &&
      source.height === rectangle.pixelHeight &&
      codePoints.length === 1
      ? { rectangle, source, glyphId: codePoints[0].codePointAt(0)!, raw: rawImageMips[rectangle.level]?.get(letter) }
      : null;
  });
  if (items.some((item) => !item)) return null;
  const valid = items as Array<NonNullable<(typeof items)[number]>>;
  const byId = new Map<number, typeof valid>();
  for (const item of valid) {
    const entries = byId.get(item.glyphId) ?? [];
    if (entries.some((entry) => entry.rectangle.level === item.rectangle.level)) return null;
    entries.push(item);
    byId.set(item.glyphId, entries);
  }
  const heads = [...byId].map(([glyphId, entries]) => ({
    glyphId,
    source: entries.find((entry) => entry.rectangle.level === 0)?.source ?? entries[0].source
  }));
  const basics = await createBasicGlyphBinaries(
    heads.map(({ glyphId, source }) => ({ glyphId, raster: packGlyphPixels(source) }))
  );
  const binaries = new Map(heads.map((head, index) => [head.glyphId, basics[index]]));
  for (const [glyphId, entries] of byId) {
    let binary = binaries.get(glyphId)!;
    for (const entry of entries) {
      if (entry.rectangle.level === 0 || entry.raw) continue;
      binary = await setMipImageGlyphEffects(binary, glyphId, entry.rectangle.level, packGlyphPixels(entry.source), {});
    }
    binaries.set(glyphId, binary);
  }
  const hasRaw = valid.some((item) => item.raw !== undefined);
  const packed = await packBakedGlyphLevels(
    valid.map(({ glyphId, rectangle, raw }) => ({
      binary: raw?.binary ?? binaries.get(glyphId)!,
      level: rectangle.level,
      ...(hasRaw
        ? {
            crop: { x: raw?.cropX ?? 0, y: raw?.cropY ?? 0, width: rectangle.pixelWidth, height: rectangle.pixelHeight }
          }
        : {})
    }))
  );
  if (!packed) throw new Error('Font glyphs cannot fit in one 4096 × 4096 px atlas.');
  const { width, pixels } = unpackGlyphPixels(packed.atlas);
  const canvas = new OffscreenCanvas(width, width);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create baked atlas canvas');
  const image = context.createImageData(width, width);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  const keyed = new Map(valid.map((item) => [`${item.rectangle.level}:${item.glyphId}`, item.rectangle]));
  const placed = packed.placements.map((placement) => {
    const rectangle = keyed.get(`${placement.level}:${placement.glyphId}`);
    if (!rectangle || placement.width !== rectangle.pixelWidth || placement.height !== rectangle.pixelHeight)
      throw new Error('Invalid baked glyph level atlas placement');
    return { ...rectangle, x: placement.x - ATLAS_PADDING, y: placement.y - ATLAS_PADDING };
  });
  const previous = reuse?.pages.has(page) ? reuse.atlases[page] : undefined;
  return {
    atlases: [previous && previous.width === width && previous.height === width ? previous : canvas],
    placed,
    largest: width
  };
}

/** Combine every size level into one page per enabled charset atlas. */
export async function combineMipAtlases(
  levels: Array<ExportProjectData & { glyphPixelSources?: ReadonlyMap<string, GlyphPixelSource> }>,
  groups: GlyphGroup[],
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> },
  bakedPixels: ReadonlyArray<ReadonlyMap<string, PixelSource>> = [],
  rawImageMips: ReadonlyArray<ReadonlyMap<string, BakedImageMip>> = []
): Promise<{ levels: ExportProjectData[]; atlas: CanvasSource; atlases: CanvasSource[]; atlasNames: string[] }> {
  const atlasNames = getAtlasNames(groups);
  const pageByLetter = getAtlasPageByLetter(groups);
  const rectangles: GlyphRectangle[] = [];
  levels.forEach((level, levelIndex) => {
    const sourcePadding = level.layout.padding;
    level.glyphList.forEach((glyph, glyphIndex) => {
      if (glyph.width <= 0 || glyph.height <= 0) return;
      const pixelSource = level.glyphPixelSources?.get(glyph.letter);
      const bakedSource = bakedPixels[levelIndex]?.get(glyph.letter);
      const source = bakedSource ?? pixelSource?.canvas ?? level.packCanvases?.[glyph.page];
      if (!source) throw new Error(`Missing atlas page for glyph ${glyph.letter}`);
      rectangles.push({
        level: levelIndex,
        glyph: glyphIndex,
        page: pageByLetter.get(glyph.letter) ?? 0,
        x: 0,
        y: 0,
        width: glyph.width + ATLAS_PADDING * 2,
        height: glyph.height + ATLAS_PADDING * 2,
        source,
        sourceX: bakedSource ? 0 : (pixelSource?.x ?? glyph.x + sourcePadding),
        sourceY: bakedSource ? 0 : (pixelSource?.y ?? glyph.y + sourcePadding),
        pixelWidth: glyph.width,
        pixelHeight: glyph.height
      });
    });
  });
  const binaryPages = await Promise.all(
    atlasNames.map(async (_, page) => {
      const items = rectangles.filter((rectangle) => rectangle.page === page);
      return levels.length === 1
        ? packSingleBakedAtlas(items, levels[0], bakedPixels[0], page, reuse)
        : packMultiBakedAtlas(items, levels, bakedPixels, rawImageMips, page, reuse);
    })
  );
  const binaryPacked = binaryPages.every((result) => result !== null)
    ? {
        atlases: binaryPages.map((result) => result!.atlases[0]),
        placed: binaryPages.flatMap((result) => result!.placed),
        largest: Math.max(...binaryPages.map((result) => result!.largest))
      }
    : null;
  const { atlases, placed, largest } = binaryPacked ?? (await packGlyphRectangles(rectangles, atlasNames, reuse));
  const positions = new Map(
    placed.map(
      (rectangle) =>
        [`${rectangle.level}:${rectangle.glyph}`, { x: rectangle.x, y: rectangle.y, page: rectangle.page }] as const
    )
  );
  return {
    atlas: atlases[0],
    atlases,
    atlasNames,
    levels: levels.map((level, levelIndex) => ({
      ...level,
      glyphPixelSources: undefined,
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

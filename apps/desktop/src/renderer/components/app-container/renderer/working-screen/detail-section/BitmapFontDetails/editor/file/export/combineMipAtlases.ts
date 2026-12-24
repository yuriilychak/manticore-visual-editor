import type { ExportProjectData } from '@snowb/export-core';
import { createBasicGlyphBinaries, packBakedGlyphLevels, packBakedGlyphs } from '@snowb/export-core/compositor-wasm';
import { createMultiLevelGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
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
    rectangles.some((rectangle) => rectangle.page !== page || rectangle.level >= 64)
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
  const binaries = new Map(
    await Promise.all(
      [...byId].map(async ([glyphId, entries]) => {
        const sources = new Map(entries.map((entry) => [entry.rectangle.level, packGlyphPixels(entry.source)]));
        const base = sources.get(0) ?? sources.values().next().value!;
        const lastLevel = Math.max(...sources.keys());
        const levels = Array.from({ length: lastLevel + 1 }, (_, index) => ({ basic: sources.get(index) ?? base }));
        return [glyphId, await createMultiLevelGlyphFromSettings(glyphId, levels)] as const;
      })
    )
  );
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
  const keyed = new Map(valid.map((item) => [`${item.rectangle.level}:${item.glyphId}`, item.rectangle]));
  return finishBakedPage(packed, keyed, page, reuse);
}

type Placement = Pick<GlyphRectangle, 'level' | 'glyph' | 'page' | 'pixelWidth' | 'pixelHeight'>;
type Reuse = { atlases: CanvasSource[]; pages: ReadonlySet<number> };

function finishBakedPage<T extends Placement>(
  packed: Awaited<ReturnType<typeof packBakedGlyphLevels>>,
  keyed: Map<string, T>,
  page: number,
  reuse?: Reuse
) {
  if (!packed) throw new Error('Font glyphs cannot fit in one 4096 × 4096 px atlas.');
  const { width, pixels } = unpackGlyphPixels(packed.atlas);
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
    atlases: [previous && previous.width === width && previous.height === width ? previous : canvas],
    placed,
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
      if (!preview || Array.from(letter).length !== 1 || level >= 64) return null;
      const { binary, x, y } = preview;
      if (![x, y].every((v) => Number.isInteger(v) && v >= -32767 && v <= 32768)) return null;
      const previewGlyphId = letter.codePointAt(0)!;
      const page = pageByLetter.get(letter) ?? 0;
      const { entries, keyed } = pages[page];
      const key = `${level}:${previewGlyphId}`;
      if (keyed.has(key) || entries.length >= 32768) return null;
      keyed.set(key, { level, glyph, page, pixelWidth: width, pixelHeight: height });
      entries.push({ binary, previewGlyphId, level, crop: { x: -x, y: -y, width, height } });
    }
  }
  if (pages.some(({ entries }) => !entries.length)) return null;
  const packed = await Promise.all(
    pages.map(async ({ entries, keyed }, page) =>
      finishBakedPage(await packBakedGlyphLevels(entries), keyed, page, reuse)
    )
  );
  return assembleLevels(
    levels,
    atlasNames,
    pageByLetter,
    packed.map((result) => result.atlases[0]),
    packed.flatMap((result) => result.placed),
    Math.max(...packed.map((result) => result.largest))
  );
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
  return assembleLevels(levels, atlasNames, pageByLetter, atlases, placed, largest);
}

function assembleLevels(
  levels: ExportProjectData[],
  atlasNames: string[],
  pageByLetter: ReadonlyMap<string, number>,
  atlases: CanvasSource[],
  placed: Pick<GlyphRectangle, 'level' | 'glyph' | 'page' | 'x' | 'y'>[],
  largest: number
) {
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

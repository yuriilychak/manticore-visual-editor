import {
  type CompositeGlyphEffect,
  CompositeGlyphLayer,
  type CompositeGlyphLayerData,
  type ExportGlyphData,
  type ExportProjectData
} from '@snowb/export-core';
import {
  buildEditorFontBinary,
  decodeKerningDirectory,
  decodeMetricDirectory,
  encodeKerningDirectory,
  encodeMetricDirectory,
  isValidGlyphBinary
} from '@snowb/export-core/compositor-wasm';

import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';

import { restoreAtlasDirectory } from './atlasDirectory';

interface StoredGlyph extends Omit<ExportGlyphData, 'effects'> {
  effects: Array<[CompositeGlyphEffect, CompositeGlyphLayerData[]]>;
}

interface StoredLevel {
  size: number;
  lineHeight: number;
  fontSize: number;
  fontTop: number;
  fontAlphabetic: number;
  glyphFontSizes: number[];
  layout: ExportProjectData['layout'];
  globalAdjustMetric: ExportProjectData['globalAdjustMetric'];
  glyphs: StoredGlyph[];
}

export interface StoredGlyphLayerCache {
  version: 3;
  fontBinary?: Uint8Array;
  kerningBinary?: Uint8Array;
  metricBinary?: Uint8Array;
  imageBinaries?: Array<[string, Uint8Array]>;
  textBinaries?: Array<[string, Uint8Array]>;
  sizes: number[];
  levels: StoredLevel[];
  tints: Array<[CompositeGlyphEffect, Array<[number, number]>]>;
  packed?: {
    directory?: Uint8Array;
    key: string;
    names: string[];
    pages: Array<{ width: number; height: number; pixels: Uint8Array }>;
  };
}

export function packedAtlasKey(base: ExportProjectData, groups: GlyphGroup[], baked: boolean): string {
  return JSON.stringify({
    baked,
    groups,
    outputFont: base.outputFont,
    layout: base.layout,
    globalAdjustMetric: base.globalAdjustMetric,
    glyphs: base.glyphList,
    font: { size: base.style.font.size, top: base.style.font.top, alphabetic: base.style.font.alphabetic }
  });
}

function fontDirectory(cache: StoredGlyphLayerCache, base: ExportProjectData, groups: GlyphGroup[], baked: boolean) {
  const size = base.outputFont?.size ?? base.style.font.size;
  return buildEditorFontBinary({
    composit: !baked,
    size,
    sizeRange: base.outputFont?.sizeRange ?? [size, size],
    levels: cache.levels,
    groups,
    letters: base.glyphList.map(({ letter }) => letter)
  });
}

export async function capturePackedAtlasCache(
  cache: StoredGlyphLayerCache,
  family: {
    atlases: CanvasSource[];
    atlasNames: string[];
    atlasPixels: Uint8Array[];
    previewDirectory: Uint8Array;
    metricBinary?: Uint8Array;
    kerningBinary?: Uint8Array;
    levels?: ExportProjectData[];
    kerningByFirst?: Parameters<typeof encodeKerningDirectory>[0];
    imageBinaries?: Array<[string, Uint8Array]>;
    textBinaries?: Array<[string, Uint8Array]>;
  },
  base: ExportProjectData,
  groups: GlyphGroup[],
  baked: boolean
): Promise<void> {
  cache.imageBinaries = family.imageBinaries ?? [];
  cache.textBinaries = family.textBinaries ?? [];
  if (family.levels?.every((level) => level.runtimeMetrics))
    cache.metricBinary = family.metricBinary ?? (await encodeMetricDirectory(family.levels));
  if (family.kerningByFirst)
    cache.kerningBinary =
      family.kerningBinary ??
      (await encodeKerningDirectory(family.kerningByFirst, base.outputFont?.size ?? base.style.font.size));
  cache.fontBinary = await fontDirectory(cache, base, groups, baked);
  cache.packed = {
    key: packedAtlasKey(base, groups, baked),
    names: [...family.atlasNames],
    pages: family.atlases.map(({ width, height }, index) => {
      const pixels = family.atlasPixels[index];
      if (pixels?.length !== width * height * 4) throw new Error('Invalid font atlas snapshot.');
      return { width, height, pixels: pixels.slice() };
    })
  };
  cache.packed.directory = family.previewDirectory;
  cache.tints = [];
  for (const level of cache.levels) for (const glyph of level.glyphs) glyph.effects = [];
}

interface PackedFamily {
  previewDirectory?: Uint8Array;
  levels: ExportProjectData[];
  tints: Map<CompositeGlyphEffect, Map<number, number>>;
}

/** Version 3 keeps the completed pages and editable glyphs without duplicating sprite rasters. */
export function captureGlyphLayerCache(family: PackedFamily, sizes: number[]): StoredGlyphLayerCache {
  const levels = family.levels.map((level, levelIndex): StoredLevel => ({
    size: level.outputFont?.size ?? sizes[levelIndex],
    lineHeight: level.outputFont?.lineHeight ?? sizes[levelIndex],
    fontSize: level.style.font.size,
    fontTop: level.style.font.top,
    fontAlphabetic: level.style.font.alphabetic,
    glyphFontSizes: level.glyphFonts?.map((font) => font.size) ?? [],
    layout: { ...level.layout },
    globalAdjustMetric: { ...level.globalAdjustMetric },
    glyphs: level.glyphList.map(({ effects, ...glyph }) => ({
      ...glyph,
      effects: family.previewDirectory
        ? []
        : Array.from(
            effects ?? [],
            ([effect, layers]) =>
              [effect, layers.map((layer) => layer.toObject())] as [CompositeGlyphEffect, CompositeGlyphLayerData[]]
          )
    }))
  }));
  return {
    version: 3,
    sizes: [...sizes],
    levels,
    tints: family.previewDirectory ? [] : Array.from(family.tints, ([effect, colors]) => [effect, [...colors]])
  };
}

/** Old caches copied pre-packing layer coordinates into the saved runtime records. */
export function hasInvalidSavedCompositePlacements(cache: StoredGlyphLayerCache): boolean {
  return cache.levels.some((level) =>
    level.glyphs.some((glyph) =>
      glyph.effects.some(([, layers]) =>
        layers.some(
          (layer) =>
            layer.width > 0 &&
            layer.height > 0 &&
            (!Number.isInteger(layer.x) || !Number.isInteger(layer.y) || layer.x < 1 || layer.y < 1)
        )
      )
    )
  );
}

export function isUsableGlyphLayerCache(
  cache: StoredGlyphLayerCache | null | undefined,
  sizes: number[],
  base: ExportProjectData
): cache is StoredGlyphLayerCache {
  return (
    cache?.version === 3 &&
    Array.isArray(cache.sizes) &&
    Array.isArray(cache.levels) &&
    Array.isArray(cache.tints) &&
    cache.sizes.length === sizes.length &&
    cache.sizes.every((size, index) => size === sizes[index]) &&
    cache.levels.length === sizes.length &&
    cache.levels.every(
      (level) =>
        Array.isArray(level.glyphs) &&
        level.glyphs.length === base.glyphList.length &&
        level.glyphs.every((glyph, index) => glyph.letter === base.glyphList[index].letter)
    )
  );
}

// A generation-only editor has no live canvas coordinates. Compare the saved
// project inputs and validate the packed coordinates against their own pages.
export async function restoreGenerationFamily(
  cache: StoredGlyphLayerCache | null,
  base: ExportProjectData,
  sizes: number[],
  groups: GlyphGroup[],
  baked: boolean
) {
  if (!isUsableGlyphLayerCache(cache, sizes, base) || !cache.packed)
    throw new Error('Open and save the bitmap font to create a current atlas snapshot.');
  const saved = JSON.parse(cache.packed.key);
  if (
    saved.baked !== baked ||
    JSON.stringify(saved.groups) !== JSON.stringify(groups) ||
    JSON.stringify(saved.outputFont) !== JSON.stringify(base.outputFont) ||
    JSON.stringify(saved.globalAdjustMetric) !== JSON.stringify(base.globalAdjustMetric) ||
    !Array.isArray(saved.glyphs) ||
    saved.glyphs.length !== base.glyphList.length ||
    base.glyphList.some((glyph, i) => saved.glyphs[i].letter !== glyph.letter || saved.glyphs[i].type !== glyph.type)
  )
    throw new Error('The saved bitmap font atlas does not match the project.');
  const restored = await buildCachedFontFamily(
    cache,
    {
      ...base,
      layout: saved.layout,
      glyphList: saved.glyphs,
      style: { font: { ...base.style.font, ...saved.font } }
    },
    groups,
    baked
  );
  const pages = getAtlasPageByLetter(groups);
  for (const [index, level] of restored.levels.entries()) {
    if (level.outputFont?.size !== sizes[index]) throw new Error('Invalid saved font size.');
    for (const glyph of level.glyphList) {
      const page = restored.atlases[pages.get(glyph.letter) ?? 0];
      const quads = glyph.effects
        ? [...glyph.effects.values()].flat()
        : glyph.width && glyph.height
          ? [
              {
                x: glyph.x + level.layout.padding,
                y: glyph.y + level.layout.padding,
                width: glyph.width,
                height: glyph.height,
                xOffset: 0,
                yOffset: 0
              }
            ]
          : [];
      for (const { x, y, width, height, xOffset, yOffset } of quads) {
        if (
          !page ||
          ![x, y, width, height].every(Number.isInteger) ||
          !Number.isFinite(xOffset) ||
          !Number.isFinite(yOffset) ||
          width < 1 ||
          height < 1 ||
          x < 1 ||
          y < 1 ||
          x + width >= page.width ||
          y + height >= page.height
        )
          throw new Error(`Invalid saved atlas placement for ${glyph.letter}.`);
      }
    }
  }
  return restored;
}

export async function buildCachedFontFamily(
  cache: StoredGlyphLayerCache,
  base: ExportProjectData,
  groups: GlyphGroup[],
  baked: boolean
) {
  if (cache.version !== 3) throw new Error('Unsupported bitmap font cache format');
  if (!baked && hasInvalidSavedCompositePlacements(cache))
    throw new Error('The saved bitmap font has unpositioned composite layers. Rebuild and save the atlas.');
  if (cache.fontBinary !== undefined) {
    const expected = await fontDirectory(cache, base, groups, baked);
    const stored = cache.fontBinary;
    if (
      !(stored instanceof Uint8Array) ||
      stored.length !== expected.length ||
      expected.some((byte, i) => stored[i] !== byte)
    )
      throw new Error('The saved bitmap font directory does not match the project.');
  }
  for (const type of ['image', 'text'] as const) {
    const letters = new Set(
      base.glyphList.filter((glyph) => (glyph.type ?? 'text') === type).map((glyph) => glyph.letter)
    );
    const binaries = type === 'image' ? cache.imageBinaries : cache.textBinaries;
    for (const [letter, binary] of binaries ?? []) {
      if (
        !letters.delete(letter) ||
        !(binary instanceof Uint8Array) ||
        !(await isValidGlyphBinary(binary, letter, cache.levels.length, type))
      )
        throw new Error(`Invalid saved ${type} glyph for ${letter}.`);
    }
  }
  const packed = cache.packed;
  if (
    packed?.key !== packedAtlasKey(base, groups, baked) ||
    packed.names.length !== packed.pages.length ||
    packed.names.length !== getAtlasNames(groups).length ||
    !packed.names.every((name, index) => name === getAtlasNames(groups)[index]) ||
    !packed.pages.every(
      (page) =>
        Number.isInteger(page.width) &&
        Number.isInteger(page.height) &&
        page.width > 0 &&
        page.width <= 4096 &&
        page.height <= 4096 &&
        page.height > 0 &&
        page.pixels instanceof Uint8Array &&
        page.pixels.length === page.width * page.height * 4
    )
  )
    throw new Error('The saved bitmap font atlas is missing or does not match the project.');
  if (!(packed.directory instanceof Uint8Array)) throw new Error('Missing saved atlas placement directory');
  if (cache.tints.length || cache.levels.some((level) => level.glyphs.some((glyph) => glyph.effects.length)))
    throw new Error('Unexpected duplicate saved atlas placements');
  cache = await restoreAtlasDirectory(cache, groups, baked);
  const tints = new Map(cache.tints.map(([effect, colors]) => [effect, new Map(colors)]));
  const atlases = packed.pages.map((page) => {
    const canvas = new OffscreenCanvas(page.width, page.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not restore the saved font atlas preview.');
    const image = context.createImageData(page.width, page.height);
    image.data.set(page.pixels);
    context.putImageData(image, 0, 0);
    return canvas;
  });
  const levels: ExportProjectData[] = cache.levels.map((level) => ({
    ...base,
    outputFont: { size: level.size, lineHeight: level.lineHeight },
    style: { font: { ...base.style.font, size: level.fontSize, top: level.fontTop, alphabetic: level.fontAlphabetic } },
    glyphFonts: base.glyphFonts?.map((font, index) => ({ ...font, size: level.glyphFontSizes[index] ?? font.size })),
    layout: { ...level.layout },
    globalAdjustMetric: { ...level.globalAdjustMetric },
    glyphList: level.glyphs.map(({ effects, ...glyph }) => ({
      ...glyph,
      effects: baked
        ? undefined
        : new Map(effects.map(([effect, layers]) => [effect, layers.map((layer) => new CompositeGlyphLayer(layer))]))
    })),
    packCanvases: atlases
  }));
  return {
    atlas: atlases[0],
    atlases,
    previewDirectory: packed.directory.slice(),
    metricBinary: cache.metricBinary?.slice(),
    kerningBinary: cache.kerningBinary?.slice(),
    atlasPixels: packed.pages.map(({ pixels }) => pixels),
    atlasNames: packed.names,
    levels: cache.metricBinary === undefined ? levels : await decodeMetricDirectory(cache.metricBinary, levels),
    tints,
    imageBinaries: cache.imageBinaries,
    textBinaries: cache.textBinaries,
    kerningByFirst:
      cache.kerningBinary === undefined
        ? undefined
        : await decodeKerningDirectory(cache.kerningBinary, base.outputFont?.size ?? base.style.font.size),
    marginsApplied: true
  };
}

let restoredCache: StoredGlyphLayerCache | null = null;

export function setRestoredGlyphLayerCache(cache: StoredGlyphLayerCache | null): void {
  restoredCache = cache;
}

export function takeRestoredGlyphLayerCache(): StoredGlyphLayerCache | null {
  const cache = restoredCache;
  restoredCache = null;
  return cache;
}

import {
  type CompositeGlyphEffect,
  CompositeGlyphLayer,
  type CompositeGlyphLayerData,
  type ExportGlyphData,
  type ExportProjectData
} from '@snowb/export-core';
import { buildEditorFontBinary, isValidGlyphBinary, joinPreviewLevels } from '@snowb/export-core/compositor-wasm';

import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';

import { atlasDirectory } from './atlasDirectory';
import { GlyphComposite } from './GlyphComposite';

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
  version: 1;
  fontBinary?: Uint8Array;
  imageBinaries?: Array<[string, Uint8Array]>;
  textBinaries?: Array<[string, Uint8Array]>;
  sizes: number[];
  levels: StoredLevel[];
  sprites: Array<{ id: number; width: number; height: number; pixels: Uint8Array }>;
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

async function collectBinaries(
  previews: Map<string, Uint8Array>[] | undefined,
  saved: Array<[string, Uint8Array]> | undefined,
  levelCount: number
): Promise<Array<[string, Uint8Array]>> {
  if (!previews) return saved ?? [];
  const binaries: Array<[string, Uint8Array]> = [];
  if (!levelCount || previews.length !== levelCount) return binaries;
  for (const letter of previews[0].keys()) {
    const levels = previews.map((level) => level.get(letter));
    if (levels.every((binary): binary is Uint8Array => binary !== undefined))
      binaries.push([letter, await joinPreviewLevels(letter, levels)]);
  }
  return binaries;
}

export async function capturePackedAtlasCache(
  cache: StoredGlyphLayerCache,
  family: {
    atlases: CanvasSource[];
    atlasNames: string[];
    atlasPixels: Uint8Array[];
    imagePreviews?: Map<string, Uint8Array>[];
    textPreviews?: Map<string, Uint8Array>[];
    imageBinaries?: Array<[string, Uint8Array]>;
    textBinaries?: Array<[string, Uint8Array]>;
  },
  base: ExportProjectData,
  groups: GlyphGroup[],
  baked: boolean
): Promise<void> {
  cache.imageBinaries = await collectBinaries(family.imagePreviews, family.imageBinaries, cache.levels.length);
  cache.textBinaries = await collectBinaries(family.textPreviews, family.textBinaries, cache.levels.length);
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
  cache.packed.directory = await atlasDirectory(cache, groups, baked);
}

interface FamilyWithComposites {
  levels: ExportProjectData[];
  composites: GlyphComposite[][];
  tints: Map<CompositeGlyphEffect, Map<number, number>>;
}

/** Keep one byte buffer per sprite even when several glyph layers reuse it. */
export function captureGlyphLayerCache(family: FamilyWithComposites, sizes: number[]): StoredGlyphLayerCache {
  const sprites = new Map<number, StoredGlyphLayerCache['sprites'][number]>();
  const levels = family.levels.map((level, levelIndex): StoredLevel => ({
    size: level.outputFont?.size ?? sizes[levelIndex],
    lineHeight: level.outputFont?.lineHeight ?? sizes[levelIndex],
    fontSize: level.style.font.size,
    fontTop: level.style.font.top,
    fontAlphabetic: level.style.font.alphabetic,
    glyphFontSizes: level.glyphFonts?.map((font) => font.size) ?? [],
    layout: { ...level.layout },
    globalAdjustMetric: { ...level.globalAdjustMetric },
    glyphs: level.glyphList.map((glyph, glyphIndex) => {
      const data = { ...glyph };
      delete data.effects;
      const effects = Array.from(family.composites[levelIndex][glyphIndex].effects, ([effect, layers]) => {
        const placed = glyph.effects?.get(effect);
        if (glyph.effects && (!placed || placed.length !== layers.length))
          throw new Error(`Packed glyph layers do not match ${glyph.letter}`);
        return [
          effect,
          layers.map(({ layer, pixels }, index) => {
            if (!sprites.has(layer.sprite))
              sprites.set(layer.sprite, {
                id: layer.sprite,
                width: layer.width,
                height: layer.height,
                pixels
              });
            return (placed?.[index] ?? layer).toObject();
          })
        ] as [CompositeGlyphEffect, CompositeGlyphLayerData[]];
      });
      return { ...data, effects };
    })
  }));
  return {
    version: 1,
    sizes: [...sizes],
    levels,
    sprites: [...sprites.values()],
    tints: Array.from(family.tints, ([effect, colors]) => [effect, [...colors]])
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
    cache?.version === 1 &&
    Array.isArray(cache.sizes) &&
    Array.isArray(cache.levels) &&
    Array.isArray(cache.sprites) &&
    Array.isArray(cache.tints) &&
    cache.sizes.length === sizes.length &&
    cache.sizes.every((size, index) => size === sizes[index]) &&
    cache.levels.length === sizes.length &&
    cache.levels.every(
      (level) =>
        Array.isArray(level.glyphs) &&
        level.glyphs.length === base.glyphList.length &&
        level.glyphs.every((glyph, index) => glyph.letter === base.glyphList[index].letter)
    ) &&
    cache.sprites.every(
      (sprite) => sprite.pixels instanceof Uint8Array && sprite.pixels.length === sprite.width * sprite.height * 4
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
  const sprites = new Map(cache.sprites.map((sprite) => [sprite.id, sprite]));
  const tints = new Map(cache.tints.map(([effect, colors]) => [effect, new Map(colors)]));
  const composites = cache.levels.map((level) =>
    level.glyphs.map((glyph) => {
      const composite = new GlyphComposite(glyph.width, glyph.height, tints);
      for (const [effect, layers] of glyph.effects)
        for (const layer of layers) {
          const sprite = sprites.get(layer.sprite);
          if (!sprite) throw new Error(`Missing cached bitmap font sprite ${layer.sprite}`);
          composite.add(effect, layer, sprite.pixels);
        }
      return composite;
    })
  );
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
    packCanvases: []
  }));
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
  if (packed.directory !== undefined) {
    const stored = packed.directory;
    const expected = await atlasDirectory(cache, groups, baked);
    if (
      !(stored instanceof Uint8Array) ||
      stored.length !== expected.length ||
      expected.some((byte, index) => stored[index] !== byte)
    )
      throw new Error('Invalid saved atlas placement directory');
  }
  const atlases = packed.pages.map((page) => {
    const canvas = new OffscreenCanvas(page.width, page.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not restore the saved font atlas preview.');
    const image = context.createImageData(page.width, page.height);
    image.data.set(page.pixels);
    context.putImageData(image, 0, 0);
    return canvas;
  });
  return {
    atlas: atlases[0],
    atlases,
    atlasPixels: packed.pages.map(({ pixels }) => pixels),
    atlasNames: packed.names,
    levels,
    composites,
    tints,
    imageBinaries: cache.imageBinaries,
    textBinaries: cache.textBinaries,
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

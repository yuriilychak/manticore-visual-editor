import {
  type CompositeGlyphEffect,
  CompositeGlyphLayer,
  type CompositeGlyphLayerData,
  type ExportGlyphData,
  type ExportProjectData
} from '@snowb/export-core';

import { getAtlasNames, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';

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
  sizes: number[];
  levels: StoredLevel[];
  sprites: Array<{ id: number; width: number; height: number; pixels: Uint8Array }>;
  tints: Array<[CompositeGlyphEffect, Array<[number, number]>]>;
  packed?: {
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

export function capturePackedAtlasCache(
  cache: StoredGlyphLayerCache,
  family: { atlases: CanvasSource[]; atlasNames: string[] },
  base: ExportProjectData,
  groups: GlyphGroup[],
  baked: boolean
): void {
  cache.packed = {
    key: packedAtlasKey(base, groups, baked),
    names: [...family.atlasNames],
    pages: family.atlases.map((atlas) => {
      const canvas = new OffscreenCanvas(atlas.width, atlas.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not save the font atlas preview.');
      context.drawImage(atlas, 0, 0);
      return {
        width: canvas.width,
        height: canvas.height,
        pixels: new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data)
      };
    })
  };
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

export async function buildCachedFontFamily(
  cache: StoredGlyphLayerCache,
  base: ExportProjectData,
  groups: GlyphGroup[],
  baked: boolean
) {
  if (!baked && hasInvalidSavedCompositePlacements(cache))
    throw new Error('The saved bitmap font has unpositioned composite layers. Rebuild and save the atlas.');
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
    !packed.names.every((name, index) => name === getAtlasNames(groups)[index]) ||
    !packed.pages.every(
      (page) =>
        Number.isInteger(page.width) &&
        Number.isInteger(page.height) &&
        page.width > 0 &&
        page.height > 0 &&
        page.pixels instanceof Uint8Array &&
        page.pixels.length === page.width * page.height * 4
    )
  )
    throw new Error('The saved bitmap font atlas is missing or does not match the project.');
  const atlases = packed.pages.map((page) => {
    const canvas = new OffscreenCanvas(page.width, page.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not restore the saved font atlas preview.');
    const image = context.createImageData(page.width, page.height);
    image.data.set(page.pixels);
    context.putImageData(image, 0, 0);
    return canvas;
  });
  return { atlas: atlases[0], atlases, atlasNames: packed.names, levels, composites, tints, marginsApplied: true };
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

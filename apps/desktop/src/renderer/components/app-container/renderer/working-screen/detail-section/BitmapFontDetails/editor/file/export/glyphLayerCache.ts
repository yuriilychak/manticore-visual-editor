import {
  type CompositeGlyphEffect,
  CompositeGlyphLayer,
  type CompositeGlyphLayerData,
  type ExportGlyphData,
  type ExportProjectData
} from '@snowb/export-core';

import { ATLAS_PADDING } from '../../store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';

import { combineMipAtlases } from './combineMipAtlases';
import { GlyphComposite } from './GlyphComposite';
import { type GlyphAtlasRectangle, packGlyphRectangles } from './packGlyphRectangles';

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
      const effects = Array.from(
        family.composites[levelIndex][glyphIndex].effects,
        ([effect, layers]) =>
          [
            effect,
            layers.map(({ layer, pixels }) => {
              if (!sprites.has(layer.sprite))
                sprites.set(layer.sprite, {
                  id: layer.sprite,
                  width: layer.width,
                  height: layer.height,
                  pixels
                });
              return layer.toObject();
            })
          ] as [CompositeGlyphEffect, CompositeGlyphLayerData[]]
      );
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
  baked: boolean,
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }
) {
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
      effects: new Map(
        effects.map(([effect, layers]) => [effect, layers.map((layer) => new CompositeGlyphLayer(layer))])
      )
    })),
    packCanvases: []
  }));
  if (baked) {
    const bakedPixels = levels.map(
      (level, levelIndex) =>
        new Map(
          level.glyphList.flatMap((glyph, glyphIndex) =>
            glyph.width && glyph.height
              ? [
                  [
                    glyph.letter,
                    { pixels: composites[levelIndex][glyphIndex].bake(), width: glyph.width, height: glyph.height }
                  ] as const
                ]
              : []
          )
        )
    );
    const result = await combineMipAtlases(levels, groups, reuse, bakedPixels);
    return { ...result, composites, tints };
  }
  const pageByLetter = getAtlasPageByLetter(groups);
  const atlasNames = getAtlasNames(groups);
  const spritePages = new Map<number, number>();
  for (const level of levels)
    for (const glyph of level.glyphList)
      for (const layers of glyph.effects?.values() ?? [])
        for (const layer of layers) spritePages.set(layer.sprite, pageByLetter.get(glyph.letter) ?? 0);
  const rectangles: Array<GlyphAtlasRectangle & { sprite: number }> = cache.sprites.map((sprite) => ({
    sprite: sprite.id,
    page: spritePages.get(sprite.id) ?? 0,
    x: 0,
    y: 0,
    width: sprite.width + ATLAS_PADDING * 2,
    height: sprite.height + ATLAS_PADDING * 2,
    source: sprite,
    sourceX: 0,
    sourceY: 0,
    pixelWidth: sprite.width,
    pixelHeight: sprite.height
  }));
  const { atlases, placed, largest } = await packGlyphRectangles(rectangles, atlasNames);
  const positions = new Map(placed.map((rect) => [rect.sprite, { x: rect.x + ATLAS_PADDING, y: rect.y + ATLAS_PADDING }]));
  const packedLevels = levels.map((level) => ({
    ...level,
    glyphList: level.glyphList.map((glyph) => ({
      ...glyph,
      page: pageByLetter.get(glyph.letter) ?? 0,
      effects: new Map(
        Array.from(glyph.effects ?? [], ([effect, layers]) => [
          effect,
          layers.map(
            (layer) =>
              new CompositeGlyphLayer({
                ...layer.toObject(),
                ...positions.get(layer.sprite)
              })
          )
        ])
      )
    })),
    layout: { ...level.layout, page: atlases.length, packWidth: largest, packHeight: largest },
    packCanvases: atlases
  }));
  return { atlas: atlases[0], atlases, atlasNames, levels: packedLevels, composites, tints };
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

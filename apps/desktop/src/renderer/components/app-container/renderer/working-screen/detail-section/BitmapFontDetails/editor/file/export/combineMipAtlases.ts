import type { ExportProjectData } from '@snowb/export-core';

import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';
import type { PixelSource } from '../../utils/canvasComposition';

import { type GlyphAtlasRectangle, packGlyphRectangles } from './packGlyphRectangles';
import type { GlyphPixelSource } from './renderMipLevel';

interface GlyphRectangle extends GlyphAtlasRectangle {
  level: number;
  glyph: number;
}

/** Combine every size level into one page per enabled charset atlas. */
export async function combineMipAtlases(
  levels: Array<ExportProjectData & { glyphPixelSources?: ReadonlyMap<string, GlyphPixelSource> }>,
  groups: GlyphGroup[],
  imageSources: ReadonlyArray<ReadonlyMap<string, CanvasSource>> = [],
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> },
  bakedPixels: ReadonlyArray<ReadonlyMap<string, PixelSource>> = []
): Promise<{ levels: ExportProjectData[]; atlas: CanvasSource; atlases: CanvasSource[]; atlasNames: string[] }> {
  const atlasNames = getAtlasNames(groups);
  const pageByLetter = getAtlasPageByLetter(groups);
  const rectangles: GlyphRectangle[] = [];
  levels.forEach((level, levelIndex) => {
    const { padding } = level.layout;
    level.glyphList.forEach((glyph, glyphIndex) => {
      if (glyph.width <= 0 || glyph.height <= 0) return;
      const pixelSource = level.glyphPixelSources?.get(glyph.letter);
      const imageSource = imageSources[levelIndex]?.get(glyph.letter);
      const bakedSource = bakedPixels[levelIndex]?.get(glyph.letter);
      const source = bakedSource ?? pixelSource?.canvas ?? imageSource ?? level.packCanvases?.[glyph.page];
      if (!source) throw new Error(`Missing atlas page for glyph ${glyph.letter}`);
      rectangles.push({
        level: levelIndex,
        glyph: glyphIndex,
        page: pageByLetter.get(glyph.letter) ?? 0,
        x: 0,
        y: 0,
        width: glyph.width + padding * 2,
        height: glyph.height + padding * 2,
        padding,
        source,
        sourceX: bakedSource ? 0 : (pixelSource?.x ?? (imageSource ? 0 : glyph.x + padding)),
        sourceY: bakedSource ? 0 : (pixelSource?.y ?? (imageSource ? 0 : glyph.y + padding)),
        pixelWidth: glyph.width,
        pixelHeight: glyph.height,
        sourceWidth: imageSource && !pixelSource ? imageSource.width : glyph.width,
        sourceHeight: imageSource && !pixelSource ? imageSource.height : glyph.height
      });
    });
  });
  const { atlases, placed, largest } = await packGlyphRectangles(rectangles, atlasNames, reuse);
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
      layout: { ...level.layout, page: atlases.length, packWidth: largest, packHeight: largest },
      ui: { width: largest, height: largest },
      packCanvases: atlases
    }))
  };
}

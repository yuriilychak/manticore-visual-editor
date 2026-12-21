import type { ExportProjectData } from '@snowb/export-core';
import { type PackableRectangle, tryPackAuto } from 'maxrects-packer/rectangles';

import { MAX_ATLAS_SIZE } from '../../store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';
import type { CanvasSource } from '../../store/legend/types';
import { composeCanvas, type DrawCommand } from '../../utils/canvasComposition';

import type { GlyphPixelSource } from './renderMipLevel';

interface GlyphRectangle extends PackableRectangle {
  level: number;
  glyph: number;
}

/** Combine every size level into one page per enabled charset atlas. */
export async function combineMipAtlases(
  levels: Array<ExportProjectData & { glyphPixelSources?: ReadonlyMap<string, GlyphPixelSource> }>,
  groups: GlyphGroup[],
  imageSources: ReadonlyArray<ReadonlyMap<string, CanvasSource>> = [],
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }
): Promise<{
  levels: ExportProjectData[];
  atlas: CanvasSource;
  atlases: CanvasSource[];
  atlasNames: string[];
}> {
  const atlasNames = getAtlasNames(groups);
  const pageByLetter = getAtlasPageByLetter(groups);
  const rectanglesByPage: GlyphRectangle[][] = atlasNames.map(() => []);
  levels.forEach((level, levelIndex) => {
    const { padding } = level.layout;
    level.glyphList.forEach((glyph, glyphIndex) => {
      if (glyph.width > 0 && glyph.height > 0) {
        rectanglesByPage[pageByLetter.get(glyph.letter) ?? 0].push({
          level: levelIndex,
          glyph: glyphIndex,
          x: 0,
          y: 0,
          width: glyph.width + padding * 2,
          height: glyph.height + padding * 2
        });
      }
    });
  });

  const packedPages = await Promise.all(
    rectanglesByPage.map(async (rectangles, page) => {
      const totalArea = rectangles.reduce((sum, item) => sum + item.width * item.height, 0);
      if (
        totalArea > MAX_ATLAS_SIZE * MAX_ATLAS_SIZE ||
        rectangles.some((item) => item.width > MAX_ATLAS_SIZE || item.height > MAX_ATLAS_SIZE)
      ) {
        throw new Error(`${atlasNames[page]} glyphs cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`);
      }
      const placed = rectangles.length ? await tryPackAuto(rectangles) : [];
      if (!placed)
        throw new Error(`${atlasNames[page]} glyphs cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`);
      const side = placed.length
        ? Math.max(...placed.map((item) => Math.max(item.x + item.width, item.y + item.height)))
        : 1;
      const size = 2 ** Math.ceil(Math.log2(Math.max(1, side)));
      if (size > MAX_ATLAS_SIZE) {
        throw new Error(
          `${atlasNames[page]} glyphs need a ${size} × ${size} px atlas, exceeding the ${MAX_ATLAS_SIZE} px limit.`
        );
      }
      return { rectangles: placed, size };
    })
  );

  const largestAtlasSize = Math.max(...packedPages.map((page) => page.size));
  const positions = new Map<string, { x: number; y: number; page: number }>();
  const atlases = await Promise.all(
    packedPages.map(({ rectangles, size }, page) => {
      for (const rectangle of rectangles) {
        positions.set(`${rectangle.level}:${rectangle.glyph}`, { x: rectangle.x, y: rectangle.y, page });
      }
      const previous = reuse?.pages.has(page) ? reuse.atlases[page] : undefined;
      if (previous && previous.width === size && previous.height === size) return previous;
      const sources: CanvasSource[] = [];
      const commands: DrawCommand[] = [];
      const sourceIndex = (source: CanvasSource): number => {
        let index = sources.indexOf(source);
        if (index < 0) {
          index = sources.length;
          sources.push(source);
        }
        return index;
      };
      for (const rectangle of rectangles) {
        const level = levels[rectangle.level];
        const glyph = level.glyphList[rectangle.glyph];
        const padding = level.layout.padding;
        const pixelSource = level.glyphPixelSources?.get(glyph.letter);
        const imageSource = imageSources[rectangle.level]?.get(glyph.letter);
        if (pixelSource) {
          commands.push({
            source: sourceIndex(pixelSource.canvas),
            sx: pixelSource.x,
            sy: pixelSource.y,
            sw: glyph.width,
            sh: glyph.height,
            dx: rectangle.x + padding,
            dy: rectangle.y + padding,
            dw: glyph.width,
            dh: glyph.height
          });
        } else if (imageSource) {
          commands.push({
            source: sourceIndex(imageSource),
            sx: 0,
            sy: 0,
            sw: imageSource.width,
            sh: imageSource.height,
            dx: rectangle.x + padding,
            dy: rectangle.y + padding,
            dw: glyph.width,
            dh: glyph.height
          });
        } else {
          const source = level.packCanvases?.[glyph.page];
          if (!source) throw new Error(`Missing atlas page for glyph ${glyph.letter}`);
          commands.push({
            source: sourceIndex(source),
            sx: glyph.x + padding,
            sy: glyph.y + padding,
            sw: glyph.width,
            sh: glyph.height,
            dx: rectangle.x + padding,
            dy: rectangle.y + padding,
            dw: glyph.width,
            dh: glyph.height
          });
        }
      }
      return composeCanvas(size, size, sources, commands, true);
    })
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
        return {
          ...glyph,
          ...position,
          page: position?.page ?? pageByLetter.get(glyph.letter) ?? 0
        };
      }),
      layout: { ...level.layout, page: atlases.length, packWidth: largestAtlasSize, packHeight: largestAtlasSize },
      ui: { width: largestAtlasSize, height: largestAtlasSize },
      packCanvases: atlases
    }))
  };
}

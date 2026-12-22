import { expect, jest, test } from '@jest/globals';
import { type Canvas, createCanvas } from '@napi-rs/canvas';
import type { ExportProjectData } from '@snowb/export-core';

import { combineMipAtlases } from '../BitmapFontDetails/editor/file/export/combineMipAtlases';
import { ATLAS_PADDING } from '../BitmapFontDetails/editor/store/legend/atlasLimits';
import { createGlyphGroup } from '../BitmapFontDetails/editor/store/legend/glyphGroups';

jest.mock('../BitmapFontDetails/editor/utils/canvasComposition', () => ({
  packAtlasPage: async (
    sources: Array<{
      source: Canvas;
      sourceX: number;
      sourceY: number;
      width: number;
      height: number;
    }>
  ) => {
    const width = sources.reduce((sum, source) => sum + source.width + ATLAS_PADDING * 2, 0);
    const size = Math.max(1, width).toString(2).length;
    const atlasSize = 2 ** size;
    const canvas = createCanvas(atlasSize, atlasSize);
    const context = canvas.getContext('2d');
    let x = 0;
    const positions = sources.map((source, index) => {
      context.drawImage(
        source.source,
        source.sourceX,
        source.sourceY,
        source.width,
        source.height,
        x + ATLAS_PADDING,
        ATLAS_PADDING,
        source.width,
        source.height
      );
      const position = { index, x, y: 0 };
      x += source.width + ATLAS_PADDING * 2;
      return position;
    });
    return { atlas: canvas, size: atlasSize, positions };
  }
}));

test('combined atlas draws an image glyph from its cropped source', async () => {
  const source = createCanvas(1, 1);
  source.getContext('2d').fillRect(0, 0, 1, 1);
  const createElement = jest.spyOn(document, 'createElement').mockImplementation(() => createCanvas(1, 1) as never);

  try {
    const level = {
      layout: { padding: 0, spacing: 0 },
      glyphList: [{ letter: '★', width: 1, height: 1, x: 0, y: 0, page: -1 }],
      packCanvases: [],
      glyphPixelSources: new Map([['★', { canvas: source, x: 0, y: 0 }]])
    } as unknown as ExportProjectData;
    const result = await combineMipAtlases([level], [createGlyphGroup('Latin', '★')]);
    const pixel = (
      result.atlas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
    ).getImageData(ATLAS_PADDING, ATLAS_PADDING, 1, 1).data;
    expect(pixel[3]).toBe(255);
  } finally {
    createElement.mockRestore();
  }
});

test('combined atlas uses each size level’s own image source', async () => {
  const base = createCanvas(1, 1);
  base.getContext('2d').fillStyle = '#ff0000';
  base.getContext('2d').fillRect(0, 0, 1, 1);
  const small = createCanvas(1, 1);
  small.getContext('2d').fillStyle = '#0000ff';
  small.getContext('2d').fillRect(0, 0, 1, 1);
  const createElement = jest.spyOn(document, 'createElement').mockImplementation(() => createCanvas(1, 1) as never);
  try {
    const level = (canvas: Canvas) =>
      ({
        layout: { padding: 0, spacing: 0 },
        glyphList: [{ letter: '★', width: 1, height: 1, x: 0, y: 0, page: 0 }],
        packCanvases: [],
        glyphPixelSources: new Map([['★', { canvas, x: 0, y: 0 }]])
      }) as unknown as ExportProjectData;
    const result = await combineMipAtlases([level(base), level(small)], [createGlyphGroup('Latin', '★')]);
    const pixels = result.levels.map((item) => {
      const glyph = item.glyphList[0];
      return result.atlases[glyph.page]
        .getContext('2d')!
        .getImageData(glyph.x + ATLAS_PADDING, glyph.y + ATLAS_PADDING, 1, 1).data;
    });
    expect(pixels[0][0]).toBe(255);
    expect(pixels[1][2]).toBe(255);
  } finally {
    createElement.mockRestore();
  }
});

test('combined atlas keeps text glyph pixels from every size level', async () => {
  const colors = ['#ff0000', '#00ff00', '#0000ff'];
  const levels = colors.map((color, index) => {
    const source = createCanvas(index + 1, index + 1);
    source.getContext('2d').fillStyle = color;
    source.getContext('2d').fillRect(0, 0, source.width, source.height);
    return {
      layout: { padding: 0, spacing: 0 },
      glyphList: [{ letter: 'A', width: source.width, height: source.height, x: 0, y: 0, page: 0 }],
      packCanvases: [source]
    } as unknown as ExportProjectData;
  });

  const result = await combineMipAtlases(levels, [createGlyphGroup('Latin', 'A')]);
  expect(result.levels).toHaveLength(3);
  const pixels = result.levels.map((level) => {
    const glyph = level.glyphList[0];
    return result.atlases[glyph.page]
      .getContext('2d')!
      .getImageData(glyph.x + ATLAS_PADDING, glyph.y + ATLAS_PADDING, 1, 1).data;
  });
  expect(Array.from(pixels[0].slice(0, 3))).toEqual([255, 0, 0]);
  expect(Array.from(pixels[1].slice(0, 3))).toEqual([0, 255, 0]);
  expect(Array.from(pixels[2].slice(0, 3))).toEqual([0, 0, 255]);
});

test('combined atlas draws a smaller glyph directly from its rendered canvas', async () => {
  const rendered = createCanvas(3, 3);
  rendered.getContext('2d').fillStyle = '#000000';
  rendered.getContext('2d').fillRect(1, 1, 1, 1);
  const level = {
    layout: { padding: 2, spacing: 0 },
    glyphList: [{ letter: 'A', width: 1, height: 1, x: 0, y: 0, page: 0 }],
    packCanvases: [],
    glyphPixelSources: new Map([['A', { canvas: rendered, x: 1, y: 1 }]])
  } as unknown as ExportProjectData;

  const result = await combineMipAtlases([level], [createGlyphGroup('Latin', 'A')]);
  const glyph = result.levels[0].glyphList[0];
  const pixel = result.atlas.getContext('2d')!.getImageData(glyph.x + 2, glyph.y + 2, 1, 1).data;
  expect(pixel[3]).toBe(255);
});

test('combined atlas reuses an unchanged charset page', async () => {
  const latin = createCanvas(1, 1);
  const oldSymbol = createCanvas(1, 1);
  const newSymbol = createCanvas(1, 1);
  latin.getContext('2d').fillRect(0, 0, 1, 1);
  oldSymbol.getContext('2d').fillRect(0, 0, 1, 1);
  newSymbol.getContext('2d').fillRect(0, 0, 1, 1);
  const groups = [createGlyphGroup('Latin', 'A'), { ...createGlyphGroup('Symbols', '★'), useOwnAtlas: true }];
  const level = {
    layout: { padding: 0, spacing: 0 },
    glyphList: [
      { letter: 'A', width: 1, height: 1, x: 0, y: 0, page: 0 },
      { letter: '★', width: 1, height: 1, x: 0, y: 0, page: 0 }
    ],
    packCanvases: []
  } as unknown as ExportProjectData;
  const withSources = (symbol: Canvas) =>
    ({
      ...level,
      glyphPixelSources: new Map([
        ['A', { canvas: latin, x: 0, y: 0 }],
        ['★', { canvas: symbol, x: 0, y: 0 }]
      ])
    }) as unknown as ExportProjectData;
  const first = await combineMipAtlases([withSources(oldSymbol)], groups);
  const second = await combineMipAtlases([withSources(newSymbol)], groups, {
    atlases: first.atlases,
    pages: new Set([0])
  });

  expect(second.atlases[0]).toBe(first.atlases[0]);
  expect(second.atlases[1]).not.toBe(first.atlases[1]);
});

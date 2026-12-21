import { expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';

import { createGlyphGroup } from '../../../store/legend/glyphGroups';

import { decodeProject, encodeProject } from '../../conversion/fileTypes/mbfp/codec';

import { GlyphComposite } from '../GlyphComposite';
import { buildCachedFontFamily, captureGlyphLayerCache, isUsableGlyphLayerCache } from '../glyphLayerCache';
import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('../packGlyphRectangles', () => ({
  packGlyphRectangles: jest.fn(async (rectangles: Array<{ x: number; y: number }>) => ({
    atlases: [{ width: 8, height: 8 }],
    placed: rectangles.map((rectangle) => ({ ...rectangle, x: 1, y: 2 })),
    largest: 8
  }))
}));

test('saved layer bytes and effect order survive a project file round trip', async () => {
  const glyph = {
    type: 'text',
    letter: 'A',
    x: 0,
    y: 0,
    page: 0,
    width: 1,
    height: 1,
    fontWidth: 1,
    trimOffsetTop: 0,
    trimOffsetLeft: 0,
    adjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    kerning: {}
  };
  const level = {
    name: 'Test',
    outputFont: { size: 72, lineHeight: 90 },
    style: { font: { size: 72, top: 0, alphabetic: 0 } },
    layout: { page: 1, padding: 0, spacing: 1 },
    globalAdjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    glyphList: [glyph],
    ui: { width: 8, height: 8 },
    packCanvases: []
  } as unknown as ExportProjectData;
  const composite = new GlyphComposite(1, 1);
  const pixels = new Uint8Array([255, 255, 255, 255]);
  const layer = { sprite: 7, x: 0, y: 0, width: 1, height: 1, xOffset: 0, yOffset: 0 };
  composite.add(CompositeGlyphEffect.Shadow, layer, pixels);
  composite.add(CompositeGlyphEffect.Fill, layer, pixels);
  const cache = captureGlyphLayerCache(
    {
      levels: [level],
      composites: [[composite]],
      tints: new Map([[CompositeGlyphEffect.Fill, new Map([[7, 0xff0000ff]])]])
    },
    [72]
  );
  expect(cache.sprites).toHaveLength(1);
  const decoded = decodeProject(encodeProject({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer);
  const restored = decoded.extensions?.glyphLayerCache;
  if (!restored) throw new Error('Saved glyph layers are missing');
  expect(isUsableGlyphLayerCache(restored, [72], level)).toBe(true);
  expect(isUsableGlyphLayerCache(restored, [64], level)).toBe(false);
  const family = await buildCachedFontFamily(restored, level, [createGlyphGroup('Latin', 'A')], false);
  expect([...family.levels[0].glyphList[0].effects!.keys()]).toEqual([
    CompositeGlyphEffect.Shadow,
    CompositeGlyphEffect.Fill
  ]);
  expect(family.levels[0].glyphList[0].effects!.get(CompositeGlyphEffect.Fill)![0].x).toBe(3);
  expect(jest.mocked(packGlyphRectangles).mock.calls[0][0]).toHaveLength(1);
  expect(family.composites[0][0].bake()).toEqual(new Uint8Array([255, 0, 0, 255]));
});

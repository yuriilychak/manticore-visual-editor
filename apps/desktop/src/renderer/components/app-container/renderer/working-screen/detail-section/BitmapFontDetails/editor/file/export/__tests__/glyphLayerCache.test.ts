import { expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';

import { createGlyphGroup } from '../../../store/legend/glyphGroups';

import { decodeProject, encodeProject } from '../../conversion/fileTypes/mbfp/codec';

import { GlyphComposite } from '../GlyphComposite';
import {
  buildCachedFontFamily,
  captureGlyphLayerCache,
  capturePackedAtlasCache,
  hasInvalidSavedCompositePlacements,
  isUsableGlyphLayerCache
} from '../glyphLayerCache';
import { packGlyphRectangles } from '../packGlyphRectangles';

import { legacyGlyphBake } from './legacyGlyphBake';

jest.mock('../bakeGlyphComposites', () => ({ bakeGlyphComposites: jest.fn() }));
jest.mock('@snowb/export-core/compositor-wasm', () => ({}));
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
  level.glyphList[0].effects = new Map([
    [CompositeGlyphEffect.Shadow, [new CompositeGlyphLayer({ ...layer, x: 2, y: 2 })]],
    [CompositeGlyphEffect.Fill, [new CompositeGlyphLayer({ ...layer, x: 2, y: 2 })]]
  ]);
  const cache = captureGlyphLayerCache(
    {
      levels: [level],
      composites: [[composite]],
      tints: new Map([[CompositeGlyphEffect.Fill, new Map([[7, 0xff0000ff]])]])
    },
    [72]
  );
  expect(cache.sprites).toHaveLength(1);
  expect(cache.levels[0].glyphs[0].effects[0][1][0].x).toBe(2);
  expect(hasInvalidSavedCompositePlacements(cache)).toBe(false);
  const decoded = decodeProject(encodeProject({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer);
  const restored = decoded.extensions?.glyphLayerCache;
  if (!restored) throw new Error('Saved glyph layers are missing');
  expect(isUsableGlyphLayerCache(restored, [72], level)).toBe(true);
  expect(isUsableGlyphLayerCache(restored, [64], level)).toBe(false);
  await expect(buildCachedFontFamily(restored, level, [createGlyphGroup('Latin', 'A')], false)).rejects.toThrow(
    'saved bitmap font atlas is missing'
  );

  class Canvas {
    readonly pixels = new Uint8ClampedArray(4 * 4 * 4);
    readonly width = 4;
    readonly height = 4;
    getContext() {
      return {
        drawImage: (source: Canvas) => this.pixels.set(source.pixels),
        getImageData: () => ({ data: this.pixels }),
        createImageData: () => ({ data: new Uint8ClampedArray(this.pixels.length) }),
        putImageData: (image: { data: Uint8ClampedArray }) => this.pixels.set(image.data)
      };
    }
  }
  const previousCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Canvas });
  try {
    const atlas = new Canvas();
    atlas.pixels.set([5, 10, 20, 255], 0);
    const groups = [createGlyphGroup('Latin', 'A')];
    capturePackedAtlasCache(
      cache,
      { atlases: [atlas as unknown as OffscreenCanvas], atlasNames: ['Latin'] },
      level,
      groups,
      false
    );
    const saved = decodeProject(encodeProject({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer)
      .extensions?.glyphLayerCache;
    if (!saved) throw new Error('Saved atlas is missing');
    jest.mocked(packGlyphRectangles).mockClear();
    const restoredFamily = await buildCachedFontFamily(saved, level, groups, false);
    expect(packGlyphRectangles).not.toHaveBeenCalled();
    expect((restoredFamily.atlases[0] as unknown as Canvas).pixels.slice(0, 4)).toEqual(
      new Uint8ClampedArray([5, 10, 20, 255])
    );
    await expect(
      buildCachedFontFamily(saved, { ...level, layout: { ...level.layout, padding: 2 } }, groups, false)
    ).rejects.toThrow('does not match the project');
    expect([...restoredFamily.levels[0].glyphList[0].effects!.keys()]).toEqual([
      CompositeGlyphEffect.Shadow,
      CompositeGlyphEffect.Fill
    ]);
    expect(legacyGlyphBake(restoredFamily.composites[0][0])).toEqual(new Uint8Array([255, 0, 0, 255]));
    const stale = decodeProject(encodeProject({ extensions: { glyphLayerCache: saved } }).buffer as ArrayBuffer)
      .extensions!.glyphLayerCache!;
    stale.levels[0].glyphs[0].effects[0][1][0].x = 0;
    expect(hasInvalidSavedCompositePlacements(stale)).toBe(true);
    await expect(buildCachedFontFamily(stale, level, groups, false)).rejects.toThrow('unpositioned composite layers');
    capturePackedAtlasCache(
      stale,
      { atlases: [atlas as unknown as OffscreenCanvas], atlasNames: ['Latin'] },
      level,
      groups,
      true
    );
    const bakedFamily = await buildCachedFontFamily(stale, level, groups, true);
    expect(bakedFamily.levels[0].glyphList[0].effects).toBeUndefined();
  } finally {
    if (previousCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', previousCanvas);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  }
});

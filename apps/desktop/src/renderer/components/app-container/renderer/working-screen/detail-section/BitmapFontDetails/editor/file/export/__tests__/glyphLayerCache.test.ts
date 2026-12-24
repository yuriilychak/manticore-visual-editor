import { expect, jest, test } from '@jest/globals';
import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { createGlyphGroup } from '../../../store/legend/glyphGroups';

import { decodeProject, encodeProject } from '../../conversion/fileTypes/mbfp/codec';

import {
  buildCachedFontFamily,
  captureGlyphLayerCache,
  capturePackedAtlasCache,
  hasInvalidSavedCompositePlacements,
  isUsableGlyphLayerCache,
  restoreGenerationFamily
} from '../glyphLayerCache';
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
  const pixels = new Uint8Array([255, 255, 255, 255]);
  const layer = { sprite: 7, x: 0, y: 0, width: 1, height: 1, xOffset: 0, yOffset: 0 };
  level.glyphList[0].effects = new Map([
    [CompositeGlyphEffect.Shadow, [new CompositeGlyphLayer({ ...layer, x: 2, y: 2 })]],
    [CompositeGlyphEffect.Fill, [new CompositeGlyphLayer({ ...layer, x: 2, y: 2 })]]
  ]);
  const cache = captureGlyphLayerCache(
    {
      levels: [level],
      tints: new Map([[CompositeGlyphEffect.Fill, new Map([[7, 0xff0000ff]])]])
    },
    [72]
  );
  expect(cache.version).toBe(2);
  expect(cache.sprites).toBeUndefined();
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
    readonly pixels = new Uint8ClampedArray(8 * 8 * 4);
    readonly width = 8;
    readonly height = 8;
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
    atlas.pixels.set([99, 77, 22, 0], 4);
    const groups = [createGlyphGroup('Latin', 'A')];
    const basic = packGlyphPixels({ width: 1, height: 1, pixels });
    const binary = await createCompositeGlyphFromSettings(
      65,
      [
        {
          basic,
          gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 255]) }] }
        }
      ],
      'textMask'
    );
    await capturePackedAtlasCache(
      cache,
      {
        atlases: [atlas as unknown as OffscreenCanvas],
        textPreviews: [new Map([['A', binary]])],
        atlasNames: ['Latin'],
        atlasPixels: [new Uint8Array(atlas.pixels)]
      },
      level,
      groups,
      false
    );
    const saved = decodeProject(encodeProject({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer)
      .extensions?.glyphLayerCache;
    if (!saved) throw new Error('Saved atlas is missing');
    jest.mocked(packGlyphRectangles).mockClear();
    expect(saved.packed?.directory?.slice(0, 4)).toEqual(new Uint8Array([77, 65, 84, 76]));
    expect(saved.tints).toEqual([]);
    expect(saved.levels[0].glyphs[0].effects).toEqual([]);
    const packed = saved.packed!;
    await expect(
      buildCachedFontFamily({ ...saved, packed: { ...packed, directory: undefined } }, level, groups, false)
    ).rejects.toThrow('Missing saved atlas placement');
    const damaged = packed.directory!.slice();
    damaged[4] = 2;
    await expect(
      buildCachedFontFamily({ ...saved, packed: { ...packed, directory: damaged } }, level, groups, false)
    ).rejects.toThrow('placement directory');
    await expect(
      buildCachedFontFamily(
        {
          ...saved,
          version: 1,
          levels: restored.levels,
          tints: restored.tints,
          sprites: [{ id: 7, width: 1, height: 1, pixels }],
          packed: { ...packed, directory: undefined }
        },
        level,
        groups,
        false
      )
    ).resolves.toHaveProperty('levels');
    expect(saved.fontBinary?.slice(0, 4)).toEqual(new Uint8Array([77, 70, 78, 84]));
    await expect(
      buildCachedFontFamily({ ...saved, fontBinary: new Uint8Array(4) }, level, groups, false)
    ).rejects.toThrow('directory');
    expect(saved.textBinaries).toEqual([['A', binary]]);
    const wrongSource = await createCompositeGlyphFromSettings(65, [{ basic }], 'image');
    for (const invalid of [
      { textBinaries: [['A', wrongSource]] },
      {
        textBinaries: [
          ['A', binary],
          ['A', binary]
        ]
      },
      { textBinaries: [['A', binary.slice(1)]] },
      { imageBinaries: [['A', binary]] }
    ] as Partial<typeof saved>[]) {
      await expect(buildCachedFontFamily({ ...saved, ...invalid }, level, groups, false)).rejects.toThrow(
        'glyph for A'
      );
    }
    const unplaced = {
      ...level,
      glyphList: [{ ...level.glyphList[0], width: 0, height: 0 }],
      layout: { ...level.layout, padding: 2 }
    };
    const restoredFamily = await restoreGenerationFamily(saved, unplaced, [72], groups, false);
    await expect(restoreGenerationFamily(saved, unplaced, [72], groups, true)).rejects.toThrow('does not match');
    await expect(restoreGenerationFamily(null, unplaced, [72], groups, false)).rejects.toThrow('Open and save');
    const originalDirectory = packed.directory!.slice();
    // First quad starts after the header, page and glyph records.
    packed.directory![48 + 12] = 7;
    await expect(restoreGenerationFamily(saved, unplaced, [72], groups, false)).rejects.toThrow(
      'Invalid saved atlas placement'
    );
    packed.directory = originalDirectory;
    expect(restoredFamily.levels[0].glyphList[0].effects!.get(CompositeGlyphEffect.Fill)![0].x).toBe(2);
    const recaptured = captureGlyphLayerCache(restoredFamily, [72]);
    await capturePackedAtlasCache(recaptured, restoredFamily, level, groups, false);
    expect(recaptured.packed!.directory).toEqual(originalDirectory);
    expect(restoredFamily.textBinaries).toEqual(saved.textBinaries);
    expect(restoredFamily.atlasPixels[0].slice(4, 8)).toEqual(new Uint8Array([99, 77, 22, 0]));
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
    expect(restoredFamily.tints.get(CompositeGlyphEffect.Fill)?.get(7)).toBe(0xff0000ff);
    const stale = decodeProject(encodeProject({ extensions: { glyphLayerCache: saved } }).buffer as ArrayBuffer)
      .extensions!.glyphLayerCache!;
    stale.levels = restored.levels;
    stale.levels[0].glyphs[0].effects[0][1][0].x = 0;
    expect(hasInvalidSavedCompositePlacements(stale)).toBe(true);
    await expect(buildCachedFontFamily(stale, level, groups, false)).rejects.toThrow('unpositioned composite layers');
    await capturePackedAtlasCache(
      stale,
      {
        atlases: [atlas as unknown as OffscreenCanvas],
        atlasNames: ['Latin'],
        atlasPixels: [new Uint8Array(atlas.pixels)]
      },
      level,
      groups,
      true
    );
    const bakedDirectory = stale.packed!.directory!;
    expect(bakedDirectory[6]).toBe(0);
    stale.levels[0].glyphs[0].x = 1;
    await expect(buildCachedFontFamily(stale, level, groups, true)).rejects.toThrow('placement directory');
    stale.levels[0].glyphs[0].x = 0;
    const bakedFamily = await buildCachedFontFamily(stale, level, groups, true);
    expect(bakedFamily.levels[0].glyphList[0].effects).toBeUndefined();
  } finally {
    if (previousCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', previousCanvas);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  }
});

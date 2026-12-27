import { expect, test } from '@jest/globals';
import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import { atlasDirectory } from '@snowb/export-core/atlasDirectory';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { glyphLayerCache, projectCodec } from '@snowb/project-core';

import { createGlyphGroup } from '../../store/glyph-groups';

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
  const layer = { sprite: 1, x: 0, y: 0, width: 1, height: 1, xOffset: 0, yOffset: 0 };
  level.glyphList[0].effects = new Map([
    [CompositeGlyphEffect.Shadow, [new CompositeGlyphLayer({ ...layer, sprite: 0, x: 2, y: 2 })]],
    [CompositeGlyphEffect.Fill, [new CompositeGlyphLayer({ ...layer, x: 2, y: 2 })]]
  ]);
  const snapshot = glyphLayerCache.capture(
    {
      levels: [level],
      tints: new Map([[CompositeGlyphEffect.Fill, new Map([[1, 0xff0000ff]])]])
    },
    [72]
  );
  const cache = snapshot.data;
  expect(cache.version).toBe(3);
  expect(cache).not.toHaveProperty('sprites');
  expect(cache.levels[0].glyphs[0].effects[0][1][0].x).toBe(2);
  expect(snapshot.hasInvalidCompositePlacements).toBe(false);
  const decoded = projectCodec.decode(
    projectCodec.encode({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer
  );
  const restored = decoded.extensions?.glyphLayerCache;
  if (!restored) throw new Error('Saved glyph layers are missing');
  const restoredCache = glyphLayerCache.from(restored);
  expect(restoredCache.isUsable([72], level)).toBe(true);
  expect(restoredCache.isUsable([64], level)).toBe(false);
  await expect(restoredCache.restore(level, [createGlyphGroup('Latin', 'A')], false)).rejects.toThrow(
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
    const placementData = new Uint8Array(12 + 2 + 56);
    placementData.set([67, 80, 65, 49, 1, 0, 0, 0, 2, 0, 0, 0, 2, 0]);
    for (const [i, effect] of [CompositeGlyphEffect.Shadow, CompositeGlyphEffect.Fill].entries()) {
      const at = 14 + 28 * i;
      placementData.set([i, 0, 0, 0, effect, 0, i, 0], at);
      if (i) placementData.set([255, 0, 0, 255], at + 8);
      placementData.set([2, 0, 2, 0, 1, 0, 1, 0], at + 12);
    }
    const page = { width: 8, height: 8, pixels: new Uint8Array(atlas.pixels), placementData };
    await snapshot.capturePackedAtlas(
      {
        atlases: [atlas as unknown as OffscreenCanvas],
        previewDirectory: await atlasDirectory([level], groups, false, [page]),
        textBinaries: [['A', binary]],
        atlasNames: ['Latin'],
        atlasPixels: [new Uint8Array(atlas.pixels)]
      },
      level,
      groups,
      false
    );
    expect(snapshot.data.packed).toBeDefined();
    expect(restoredCache.data.packed).toBeUndefined();
    const saved = projectCodec.decode(
      projectCodec.encode({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer
    ).extensions?.glyphLayerCache;
    if (!saved) throw new Error('Saved atlas is missing');
    const savedCache = glyphLayerCache.from(saved);
    expect(saved.packed?.directory?.slice(0, 4)).toEqual(new Uint8Array([77, 65, 84, 76]));
    expect(saved.packed?.filledImageStrokes).toBe(true);
    expect(saved.tints).toEqual([]);
    expect(saved.levels[0].glyphs[0].effects).toEqual([]);
    expect(savedCache.canReuse([72], level, groups, false)).toBe(true);
    expect(savedCache.canReuse([72], level, groups, true)).toBe(false);
    expect(savedCache.canReuse([64], level, groups, false)).toBe(false);
    const packed = saved.packed!;
    expect(packed.key).toBe(packed.key >>> 0);
    expect(packed.placementKey).toBe(packed.placementKey >>> 0);
    const oldKey = JSON.stringify({
      baked: false,
      groups,
      outputFont: level.outputFont,
      layout: level.layout,
      globalAdjustMetric: level.globalAdjustMetric,
      glyphs: level.glyphList,
      font: level.style.font
    });
    const legacyPacked = { ...packed, key: oldKey } as unknown as typeof packed;
    Reflect.deleteProperty(legacyPacked, 'placementKey');
    const legacyBytes = projectCodec.encode({ extensions: { glyphLayerCache: { ...saved, packed: legacyPacked } } });
    const migrated = glyphLayerCache.from(projectCodec.decode(legacyBytes.slice().buffer).extensions?.glyphLayerCache);
    expect(migrated.canReuse([72], level, groups, false)).toBe(true);
    await expect(
      glyphLayerCache.from({ ...saved, packed: { ...packed, directory: undefined } }).restore(level, groups, false)
    ).rejects.toThrow('Missing saved atlas placement');
    const damaged = packed.directory!.slice();
    damaged[4] = 2;
    await expect(
      glyphLayerCache.from({ ...saved, packed: { ...packed, directory: damaged } }).restore(level, groups, false)
    ).rejects.toThrow('placement directory');
    for (const version of [1, 2]) {
      const legacy = { ...saved, version } as typeof saved;
      const legacyCache = glyphLayerCache.from(legacy);
      expect(legacyCache.isUsable([72], level)).toBe(false);
      await expect(legacyCache.restore(level, groups, false)).rejects.toThrow('Unsupported');
      expect(() => projectCodec.encode({ extensions: { glyphLayerCache: legacy } })).toThrow('Unsupported');
    }
    expect(saved.fontBinary?.slice(0, 4)).toEqual(new Uint8Array([77, 70, 78, 84]));
    await expect(
      glyphLayerCache.from({ ...saved, fontBinary: new Uint8Array(4) }).restore(level, groups, false)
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
      await expect(glyphLayerCache.from({ ...saved, ...invalid }).restore(level, groups, false)).rejects.toThrow(
        'glyph for A'
      );
    }
    const unplaced = {
      ...level,
      glyphList: [{ ...level.glyphList[0], width: 0, height: 0 }],
      layout: { ...level.layout, padding: 2 }
    };
    await expect(migrated.restoreForGeneration(unplaced, [72], groups, false)).resolves.toBeDefined();
    const changed = { ...unplaced, globalAdjustMetric: { ...unplaced.globalAdjustMetric, xOffset: 0.125 } };
    await expect(savedCache.restoreForGeneration(changed, [72], groups, false)).rejects.toThrow('does not match');
    const restoredFamily = await savedCache.restoreForGeneration(unplaced, [72], groups, false);
    await expect(savedCache.restoreForGeneration(unplaced, [72], groups, true)).rejects.toThrow('does not match');
    expect(() => glyphLayerCache.from(null)).toThrow('Open and save');
    const originalDirectory = packed.directory!.slice();
    // First quad starts after the header, page and glyph records.
    packed.directory![48 + 12] = 7;
    await expect(savedCache.restoreForGeneration(unplaced, [72], groups, false)).rejects.toThrow(
      'Invalid saved atlas placement'
    );
    packed.directory = originalDirectory;
    expect(restoredFamily.levels[0].glyphList[0].effects!.get(CompositeGlyphEffect.Fill)![0].x).toBe(2);
    const recaptured = glyphLayerCache.capture(restoredFamily, [72]);
    await recaptured.capturePackedAtlas(restoredFamily, level, groups, false);
    expect(recaptured.data.packed!.directory).toEqual(originalDirectory);
    expect(restoredFamily.textBinaries).toEqual(saved.textBinaries);
    expect(restoredFamily.atlasPixels[0].slice(4, 8)).toEqual(new Uint8Array([99, 77, 22, 0]));
    expect((restoredFamily.atlases[0] as unknown as Canvas).pixels.slice(0, 4)).toEqual(
      new Uint8ClampedArray([5, 10, 20, 255])
    );
    await expect(
      savedCache.restore({ ...level, layout: { ...level.layout, padding: 2 } }, groups, false)
    ).rejects.toThrow('does not match the project');
    expect([...restoredFamily.levels[0].glyphList[0].effects!.keys()]).toEqual([
      CompositeGlyphEffect.Shadow,
      CompositeGlyphEffect.Fill
    ]);
    expect(restoredFamily.tints.get(CompositeGlyphEffect.Fill)?.get(1)).toBe(0xff0000ff);
    const stale = projectCodec.decode(
      projectCodec.encode({ extensions: { glyphLayerCache: saved } }).buffer as ArrayBuffer
    ).extensions!.glyphLayerCache!;
    stale.levels = restored.levels;
    stale.levels[0].glyphs[0].effects[0][1][0].x = 0;
    const staleCache = glyphLayerCache.from(stale);
    expect(staleCache.hasInvalidCompositePlacements).toBe(true);
    await expect(staleCache.restore(level, groups, false)).rejects.toThrow('unpositioned composite layers');
    await staleCache.capturePackedAtlas(
      {
        previewDirectory: await atlasDirectory([level], groups, true, [
          { ...page, placementData: new Uint8Array(new Uint16Array([0, 0, 65, 0, 0, 0, 0, 0, 1, 1]).buffer) }
        ]),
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
    await expect(staleCache.restore(level, groups, true)).rejects.toThrow('placement directory');
    stale.levels[0].glyphs[0].x = 0;
    const bakedFamily = await staleCache.restore(level, groups, true);
    expect(bakedFamily.levels[0].glyphList[0].effects).toBeUndefined();
  } finally {
    if (previousCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', previousCanvas);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  }
});

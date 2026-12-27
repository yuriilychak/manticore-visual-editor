import { engine } from '@bitmap-font/engine';
import { glyphCell } from '@bitmap-font/export/__tests__/glyph-cell';
import { getExportProjectData } from '@bitmap-font/store';
import { renderGlyphGroups, toGlyphRenderConfig } from '@bitmap-font/store/actions/packing-actions';
import { createGlyphGroup } from '@bitmap-font/store/glyph-groups';
import { getGlyphList } from '@bitmap-font/store/glyph-store';
import { projectStore$ } from '@bitmap-font/store/project-store';
import { getPatternImage } from '@bitmap-font/store/style-setter-factory';
import { styleStore$ } from '@bitmap-font/store/style-store';
import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import type { ExportProjectData } from '@snowb/export-core';
import {
  createPreviewRenderer,
  layoutGlyphPreview,
  packBakedGlyphLevels,
  packCompositePage
} from '@snowb/export-core/compositor-wasm';
import type { GlyphRenderBuilder } from '@snowb/font-renderer';
import { glyphLayerCache, projectCodec } from '@snowb/project-core';
import { createHash } from 'node:crypto';

import { generateRuntimeFont } from '../generate-runtime-font';
import { generateSavedFont } from '../generate-saved-font';
import { GenerationInput } from '../generation-input';

function getSharedFontFamily(
  ...[project, sizes, groups, reuse]: [
    ...ConstructorParameters<typeof GenerationInput>,
    Parameters<ReturnType<typeof engine>['generate']>[1]?
  ]
) {
  return engine().generate(new GenerationInput(project, sizes, groups), reuse);
}

jest.mock('@snowb/export-core/compositor-wasm', () => {
  const bridge = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
    '@snowb/export-core/compositor-wasm'
  );
  return {
    ...bridge,
    packCompositePage: jest.fn(bridge.packCompositePage),
    packBakedGlyphLevels: jest.fn(bridge.packBakedGlyphLevels)
  };
});
jest.mock('@bitmap-font/store', () => ({ getExportProjectData: jest.fn() }));
jest.mock('@bitmap-font/store/actions/packing-actions', () => ({
  renderGlyphGroups: jest.fn(),
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn()
}));
jest.mock('@bitmap-font/store/glyph-store', () => ({ getGlyphList: jest.fn() }));
jest.mock('@bitmap-font/store/project-store', () => ({
  getProjectText: () => ' A★',
  projectStore$: { current: { id: { get: () => 1 }, text: { get: () => ' A★' } }, glyphGroups: { get: jest.fn() } }
}));
jest.mock('@bitmap-font/store/style-store', () => ({
  styleStore$: { style: { get: jest.fn() }, outputFont: { get: jest.fn(), composit: { get: jest.fn() } } }
}));
jest.mock('@bitmap-font/store/style-setter-factory', () => ({ getPatternImage: jest.fn() }));
const mockRender =
  jest.fn<(...args: ConstructorParameters<typeof GlyphRenderBuilder>) => ReturnType<GlyphRenderBuilder['build']>>();
jest.mock('@snowb/font-renderer', () => ({
  GlyphRenderBuilder: jest.fn((...args: ConstructorParameters<typeof GlyphRenderBuilder>) => ({
    build: () => mockRender(...args)
  })),
  resolveGlyphFont: () => null
}));
jest.mock(
  'texture-atlas-clusterizer',
  () => ({ createTextureAtlasClusterizer: async () => ({ applyColorMargins: async () => {}, terminate: () => {} }) }),
  { virtual: true }
);
Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: createCanvas });

test.each([true, false])(
  'save and reopen preserve runtime files across two levels and two pages (baked=%s)',
  async (baked) => {
    engine().reset();
    jest.clearAllMocks();
    const sizes = [8, 16];
    const groups = [createGlyphGroup('Latin', ' A'), { ...createGlyphGroup('Symbols', '★'), useOwnAtlas: true }];
    const source = createCanvas(4, 4);
    const ctx = source.getContext('2d');
    ctx.fillStyle = '#ab3410cc';
    ctx.fillRect(0, 0, 4, 4);
    const pattern = createCanvas(1, 1);
    pattern.getContext('2d').fillRect(0, 0, 1, 1);
    jest.mocked(getPatternImage).mockReturnValue(pattern as never);
    const style = {
      font: { fonts: [], size: 16, top: 0, alphabetic: 12 },
      fill: { type: 2, patternTexture: { scale: 1, repetition: 'repeat' } },
      stroke: { type: 0, width: 1, color: '#ffff00', strokeType: 0 },
      shadow: { color: '#11224480', blur: 1, offsetX: 1.5, offsetY: -0.25 },
      innerShadow: { color: '#22222280', blur: 1, offsetX: 1, offsetY: 0 }
    };
    const outputFont = { size: 16, sizeRange: sizes, lineHeight: 20, composit: !baked };
    const metric = { xAdvance: 0, xOffset: 0, yOffset: 0 };
    const glyphList = [' ', 'A', '★'].map((letter, index) => ({
      letter,
      type: index === 2 ? 'image' : 'text',
      x: 0,
      y: 0,
      page: index === 2 ? 1 : 0,
      width: index ? 14 : 0,
      height: index ? 14 : 0,
      trimOffsetLeft: index ? 5 : 0,
      trimOffsetTop: index ? 5 : 0,
      fontWidth: 8,
      adjustMetric: metric,
      kerning: index === 1 ? { '★': -0.5 } : {}
    }));
    const project = {
      name: 'Roundtrip',
      outputFont: { size: outputFont.size, sizeRange: sizes, lineHeight: outputFont.lineHeight },
      style,
      layout: { padding: 2 },
      globalAdjustMetric: metric,
      glyphList,
      packCanvases: []
    } as unknown as ExportProjectData;
    jest.mocked(getExportProjectData).mockReturnValue(project);
    jest.mocked(projectStore$.glyphGroups.get).mockReturnValue(groups);
    jest.mocked(styleStore$.style.get).mockReturnValue(style as never);
    jest.mocked(styleStore$.outputFont.get).mockReturnValue(outputFont as never);
    jest.mocked(styleStore$.outputFont.composit.get).mockReturnValue(!baked);
    jest.mocked(getGlyphList).mockReturnValue([
      glyphList[0],
      glyphList[1],
      {
        ...glyphList[2],
        scale: 1,
        effectFlags: 15,
        rawSource: source,
        naturalTrimOffsetLeft: 0,
        naturalTrimOffsetTop: 0
      }
    ] as never);
    jest
      .mocked(renderGlyphGroups)
      .mockResolvedValue({ canvas: source, glyphs: new Map([['A', { ...glyphList[1], fontWidth: 4 }]]) } as never);
    jest.mocked(toGlyphRenderConfig).mockReturnValue({
      ...style,
      stroke: undefined,
      fill: {
        type: 1,
        gradient: {
          type: 0,
          angle: 45,
          palette: [
            { offset: 0, color: '#f00' },
            { offset: 1, color: '#00f' }
          ]
        }
      }
    } as never);
    mockRender.mockReturnValue({
      canvas: source,
      glyphs: new Map([['A', glyphCell('A', 4)]])
    } as never);
    // Force page one to finish first. The serial runtime and page fingerprints below must still match.
    if (!baked) {
      const bridge = jest.requireActual<typeof import('@snowb/export-core/compositor-wasm')>(
        '@snowb/export-core/compositor-wasm'
      );
      let release!: () => void;
      const second = new Promise<void>((resolve) => {
        release = resolve;
      });
      jest
        .mocked(packCompositePage)
        .mockImplementationOnce(async (entries, start) => {
          await second;
          return bridge.packCompositePage(entries, start);
        })
        .mockImplementationOnce((entries, start) => bridge.packCompositePage(entries, start).finally(release));
    }
    const family = await getSharedFontFamily(project, sizes, groups);
    // A 4×4 mask with blur 1 adds three pixels per edge, translated by (2, 0).
    for (const level of family.levels) {
      expect(level.glyphList[1]).toMatchObject({ width: 10, height: 10, trimOffsetLeft: 1, trimOffsetTop: 3 });
    }
    const display = async (data: typeof family) =>
      Promise.all(data.levels.map((level) => layoutGlyphPreview(level, 'A★ A', 1.25, 20, 10)));
    const positions = await display(family);
    expect(positions[0].list[1].x).toBe((4 - 0.25 - 5) * 1.25);
    expect(baked ? packBakedGlyphLevels : packCompositePage).toHaveBeenCalledTimes(2);
    const before = await generateRuntimeFont(42, jest.fn());
    expect(before.jobs).toHaveLength(2);
    // Freeze the binary records and raw page bytes independently of the PNG codec.
    const fingerprint = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    expect({
      runtime: before.files.map((file) => fingerprint(file.data)),
      pages: family.atlases.map((page, i) => [page.width, page.height, fingerprint(family.atlasPixels[i])])
    }).toMatchSnapshot();
    const snapshot = glyphLayerCache.capture(family, sizes);
    await snapshot.capturePackedAtlas(family, project, groups, baked);
    const cache = snapshot.data;
    const saved = projectCodec.encode({
      name: project.name,
      text: ' A★',
      glyphs: { ' ': {}, A: {} },
      glyphImages: [{ letter: '★', selected: true }],
      style: { render: { mode: baked ? 0 : 1 } },
      globalAdjustMetric: metric,
      extensions: {
        glyphLayerCache: cache,
        glyphGroups: JSON.stringify(groups),
        outputFontSize: 16,
        outputLineHeight: 20,
        minFontSize: 8,
        maxFontSize: 16
      }
    });
    const generated = await generateSavedFont(42, saved.buffer as ArrayBuffer, []);
    expect(generated.files).toEqual(before.files);
    expect(generated.jobs).toEqual(before.jobs);
    const renderFrames = async (directory: Uint8Array, data: typeof family) => {
      const renderer = await createPreviewRenderer(directory, data.atlasPixels);
      try {
        return (await display(data)).map((layout, level) => {
          const frame = renderer.render({ level, layout, scale: 1.25, drawYOffset: 0.5 });
          expect(frame.pixels.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
          return fingerprint(new Uint8Array(frame.pixels.buffer));
        });
      } finally {
        renderer.dispose();
      }
    };
    const frames = await renderFrames(cache.packed!.directory!, family);
    expect(frames[0]).not.toEqual(frames[1]);
    expect(cache.packed?.directory).toBe(family.previewDirectory);
    expect(cache.textBinaries).toBe(family.textBinaries);
    expect(cache.imageBinaries).toBe(family.imageBinaries);
    const partial = await getSharedFontFamily({ ...project, name: 'Partial' }, sizes, groups, {
      atlases: family.atlases,
      pages: new Set([0])
    });
    expect(partial.atlases[0]).toBe(family.atlases[0]);
    expect(partial.atlasPixels[0]).toBe(family.atlasPixels[0]);
    expect(partial.atlases[1]).not.toBe(family.atlases[1]);
    expect(partial.levels[0].packCanvases).toBe(partial.atlases);
    expect(baked ? packBakedGlyphLevels : packCompositePage).toHaveBeenCalledTimes(3);
    ctx.clearRect(0, 0, 2, 2);
    const edited = await getSharedFontFamily({ ...project, name: 'Edited' }, sizes, groups, {
      atlases: partial.atlases,
      pages: new Set([0, 1])
    });
    expect(edited.atlases[0]).not.toBe(partial.atlases[0]);
    expect(edited.atlasPixels[0]).not.toEqual(partial.atlasPixels[0]);
    expect(edited.atlases[1]).toBe(partial.atlases[1]);
    const restored = projectCodec.decode(
      projectCodec.encode({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer
    ).extensions!.glyphLayerCache!;
    expect(restored.imageBinaries?.map(([letter]) => letter)).toEqual(['★']);
    expect(restored.textBinaries?.map(([letter]) => letter)).toEqual([' ', 'A']);
    expect(restored).not.toHaveProperty('sprites');
    expect(restored.version).toBe(3);
    expect(restored.kerningBinary?.slice(0, 4)).toEqual(new Uint8Array([77, 75, 82, 78]));
    expect(restored.metricBinary?.slice(0, 4)).toEqual(new Uint8Array([77, 77, 69, 84]));
    const badMetrics = restored.metricBinary!.slice();
    new DataView(badMetrics.buffer).setFloat64(20, NaN, true);
    await expect(
      engine().restore({ ...restored, metricBinary: badMetrics }, new GenerationInput(project, sizes, groups))
    ).rejects.toThrow('Invalid metric directory');
    const invalid = restored.kerningBinary!.slice(0, -1);
    await expect(
      engine().restore({ ...restored, kerningBinary: invalid }, new GenerationInput(project, sizes, groups))
    ).rejects.toThrow('Invalid kerning directory');
    const reopenedFont = jest.fn(() => {
      throw new Error('Unexpected font access');
    });
    project.style.font.opentype = { charToGlyphIndex: reopenedFont, unitsPerEm: 1000 } as never;
    engine().reset();
    jest.clearAllMocks();
    await engine().restore(restored, new GenerationInput(project, sizes, groups));
    const reopened = await getSharedFontFamily(project, sizes, groups);
    expect(await display(reopened)).toEqual(positions);
    expect(await renderFrames(restored.packed!.directory!, reopened)).toEqual(frames);
    expect(reopened.levels[0].packCanvases).toBe(reopened.atlases);
    expect(reopened.tints).toEqual(family.tints);
    expect(reopened.atlasPixels).toEqual(family.atlasPixels);
    const after = await generateRuntimeFont(42, jest.fn());
    expect(after).toEqual(before);
    expect(reopenedFont).not.toHaveBeenCalled();
    expect(mockRender).not.toHaveBeenCalled();
    expect(renderGlyphGroups).not.toHaveBeenCalled();
    expect(packCompositePage).not.toHaveBeenCalled();
    expect(packBakedGlyphLevels).not.toHaveBeenCalled();
  }
);

import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import type { ExportProjectData } from '@snowb/export-core';
import { layoutGlyphPreview, packAndComposePixels } from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { getFontGlyphs } from '@snowb/font-renderer';
import { createHash } from 'node:crypto';
import { getExportProjectData } from 'src/store/legend';
import { renderGlyphGroups, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { createGlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { projectStore$ } from 'src/store/legend/projectStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';

import { packAtlasPage } from '../../../utils/canvasComposition';

import { decodeProject, encodeProject } from '../../conversion/fileTypes/mbfp/codec';

import { generateRuntimeFont } from '../generateRuntimeFont';
import { captureGlyphLayerCache, capturePackedAtlasCache } from '../glyphLayerCache';
import { clearSharedFontFamily, getSharedFontFamily, restoreFontSnapshot } from '../sharedFontFamily';

jest.mock('src/store/legend', () => ({ getExportProjectData: jest.fn() }));
jest.mock('src/store/legend/actions/packingActions', () => ({
  renderGlyphGroups: jest.fn(),
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn()
}));
jest.mock('src/store/legend/glyphStore', () => ({ getGlyphList: jest.fn() }));
jest.mock('src/store/legend/projectStore', () => ({
  getProjectText: () => ' A★',
  projectStore$: { current: { id: { get: () => 1 }, text: { get: () => ' A★' } }, glyphGroups: { get: jest.fn() } }
}));
jest.mock('src/store/legend/stores/styleStore', () => ({
  styleStore$: { style: { get: jest.fn() }, outputFont: { get: jest.fn(), composit: { get: jest.fn() } } }
}));
jest.mock('src/store/legend/stores/styleSetterFactory', () => ({ getPatternImage: jest.fn() }));
jest.mock('@snowb/font-renderer', () => ({ getFontGlyphs: jest.fn(), resolveGlyphFont: () => null }));
jest.mock('../../../utils/canvasComposition', () => ({ packAtlasPage: jest.fn() }));
jest.mock(
  'texture-atlas-clusterizer',
  () => ({ createTextureAtlasClusterizer: async () => ({ applyColorMargins: async () => {}, terminate: () => {} }) }),
  { virtual: true }
);
jest.mock(
  'texture-compressor',
  () => ({
    createTextureCompressor: async () => ({
      compress: async (_format: string, source: { pixels: Uint8Array }) => ({ data: source.pixels })
    })
  }),
  { virtual: true }
);

Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: createCanvas });

test.each([true, false])(
  'save and reopen preserve runtime files across two levels and two pages (baked=%s)',
  async (baked) => {
    clearSharedFontFamily();
    jest.clearAllMocks();
    // Run the actual worker operation in process. The compressor double returns its input for byte comparisons.
    jest.mocked(packAtlasPage).mockImplementation(async (items) => {
      const sources = items.map(({ source }) => {
        if (!('pixels' in source)) throw new Error('Expected retained pixels');
        return packGlyphPixels(source);
      });
      const packed = await packAndComposePixels(sources);
      if (!packed) throw new Error('Could not pack test glyphs');
      const { width, pixels } = unpackGlyphPixels(packed.atlas);
      return { atlas: createCanvas(width, width) as never, size: width, pixels, positions: packed.positions };
    });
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
      outputFont,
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
    jest.mocked(getFontGlyphs).mockReturnValue({
      canvas: source,
      glyphs: new Map([['A', { width: 4, height: 4, canvasX: 0, canvasY: 0, trimOffsetLeft: 0, trimOffsetTop: 0 }]])
    } as never);
    const family = await getSharedFontFamily(project, sizes, groups);
    const display = async (data: typeof family) =>
      Promise.all(data.levels.map((level) => layoutGlyphPreview(level, 'A★ A', 1.25, 20, 10)));
    const positions = await display(family);
    expect(positions[0].list[1].x).toBe((4 - 0.25 - 5) * 1.25);
    const before = await generateRuntimeFont(jest.fn());
    expect(before).toHaveLength(8);
    // Freeze the binary records and raw page bytes independently of the PNG codec.
    const fingerprint = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    expect({
      runtime: before.filter((file) => file.name.endsWith('.mbf')).map((file) => fingerprint(file.data)),
      pages: family.atlases.map((page, i) => [page.width, page.height, fingerprint(family.atlasPixels[i])])
    }).toMatchSnapshot();
    const cache = captureGlyphLayerCache(family, sizes);
    await capturePackedAtlasCache(cache, family, project, groups, baked);
    const restored = decodeProject(encodeProject({ extensions: { glyphLayerCache: cache } }).buffer as ArrayBuffer)
      .extensions!.glyphLayerCache!;
    expect(restored.imageBinaries?.map(([letter]) => letter)).toEqual(['★']);
    expect(restored.textBinaries?.map(([letter]) => letter)).toEqual(['A']);
    expect(restored.sprites).toBeUndefined();
    expect(restored.kerningBinary?.slice(0, 4)).toEqual(new Uint8Array([77, 75, 82, 78]));
    expect(restored.metricBinary?.slice(0, 4)).toEqual(new Uint8Array([77, 77, 69, 84]));
    const badMetrics = restored.metricBinary!.slice();
    new DataView(badMetrics.buffer).setFloat64(20, NaN, true);
    await expect(
      restoreFontSnapshot({ ...restored, metricBinary: badMetrics }, project, sizes, groups, baked)
    ).rejects.toThrow('Invalid metric directory');
    const invalid = restored.kerningBinary!.slice(0, -1);
    await expect(
      restoreFontSnapshot({ ...restored, kerningBinary: invalid }, project, sizes, groups, baked)
    ).rejects.toThrow('Invalid kerning directory');
    const reopenedFont = jest.fn(() => {
      throw new Error('Unexpected font access');
    });
    project.style.font.opentype = { charToGlyphIndex: reopenedFont, unitsPerEm: 1000 } as never;
    clearSharedFontFamily();
    jest.clearAllMocks();
    await restoreFontSnapshot(restored, project, sizes, groups, baked);
    const reopened = await getSharedFontFamily(project, sizes, groups);
    expect(await display(reopened)).toEqual(positions);
    expect(reopened.tints).toEqual(family.tints);
    expect(reopened.atlasPixels).toEqual(family.atlasPixels);
    const after = await generateRuntimeFont(jest.fn());
    expect(after).toEqual(before);
    expect(reopenedFont).not.toHaveBeenCalled();
    expect(getFontGlyphs).not.toHaveBeenCalled();
    expect(renderGlyphGroups).not.toHaveBeenCalled();
    expect(packAtlasPage).not.toHaveBeenCalled();
  }
);

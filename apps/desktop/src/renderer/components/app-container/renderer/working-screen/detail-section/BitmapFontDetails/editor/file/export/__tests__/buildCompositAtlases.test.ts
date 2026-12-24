import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';
import { getCompositeGlyphDrawLayers } from '@snowb/export-core/compositor-wasm';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { getGlyphList } from '../../../store/legend/glyphStore';
import { getImageGlyphPreview } from '../../../store/legend/imageGlyphCache';
import { buildImageGlyphPreview } from '../../../store/legend/imageGlyphEffects';
import { styleStore$ } from '../../../store/legend/stores/styleStore';

import { buildCompositAtlases } from '../buildCompositAtlases';
import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('src/store/legend/actions/packingActions', () => ({
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn()
}));
jest.mock('src/store/legend/glyphStore', () => ({ getGlyphList: jest.fn() }));
jest.mock('src/store/legend/projectStore', () => ({ projectStore$: { current: { text: { get: jest.fn() } } } }));
jest.mock('src/store/legend/stores/styleStore', () => ({ styleStore$: { style: { get: jest.fn() } } }));
jest.mock('src/store/legend/stores/styleSetterFactory', () => ({ getPatternImage: jest.fn() }));
jest.mock('src/store/legend/imageGlyphCache', () => ({ getImageGlyphPreview: jest.fn() }));
jest.mock('../packGlyphRectangles', () => ({ packGlyphRectangles: jest.fn() }));

Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: createCanvas });

test.each(Array.from({ length: 16 }, (_, index) => index))(
  'packs the retained image layers for flags %i',
  async (flags) => {
    const source = createCanvas(12, 12);
    const context = source.getContext('2d');
    context.fillStyle = '#aabbcc';
    context.fillRect(0, 0, 12, 12);
    const style = {
      fill: { type: 0, color: '#ff008080' },
      stroke: { type: 0, color: '#00f', width: 1 },
      shadow: { color: '#00880080', offsetX: 1.5, offsetY: -0.5, blur: 1 },
      innerShadow: { color: '#111', offsetX: 2, offsetY: 0, blur: 1 }
    };
    jest.mocked(styleStore$.style.get).mockReturnValue(style as never);
    jest
      .mocked(getGlyphList)
      .mockReturnValue([{ letter: 'A', type: 'image', rawSource: source, scale: 1, effectFlags: flags }] as never);
    jest.mocked(getImageGlyphPreview).mockImplementation(buildImageGlyphPreview);
    jest
      .mocked(packGlyphRectangles)
      .mockImplementation(async (rectangles) => ({
        atlases: [source as never],
        atlasPixels: [new Uint8Array(12 * 12 * 4)],
        placed: rectangles,
        largest: 64
      }));
    const level = {
      outputFont: { size: 72 },
      glyphList: [{ letter: 'A', width: 24, height: 24 }],
      layout: {}
    } as unknown as ExportProjectData;
    const result = await buildCompositAtlases([level], [], 72);
    const commands = await getCompositeGlyphDrawLayers(result.imagePreviews[0].get('A')!, 0);
    const layers = Array.from(result.levels[0].glyphList[0].effects!.values()).flat();
    const expected = [
      ...(flags & 4 ? [CompositeGlyphEffect.Shadow] : []),
      ...(flags & 2 ? [CompositeGlyphEffect.Stroke] : []),
      CompositeGlyphEffect.Image,
      ...(flags & 1 ? [CompositeGlyphEffect.Fill] : []),
      ...(flags & 8 ? [CompositeGlyphEffect.InnerShadow] : [])
    ];
    expect([...result.levels[0].glyphList[0].effects!.keys()]).toEqual(expected);
    const rectangles = jest.mocked(packGlyphRectangles).mock.calls.at(-1)![0];
    expect(rectangles).toHaveLength(commands.length);
    commands.forEach((command, i) => {
      const { width, height, pixels } = unpackGlyphPixels(command.pixels);
      expect(rectangles[i].source).toEqual({ width, height, pixels });
      expect(layers[i]).toMatchObject({ sprite: i, xOffset: 6 + command.xOffset, yOffset: 6 + command.yOffset });
      expect(result.tints.get(expected[i])?.get(i)).toBe(command.intrinsicColor ? undefined : command.tint);
      if (command.kind === 'innerShadow' && flags === 8)
        expect(pixels[3]).toBeGreaterThan(pixels[(6 * width + 6) * 4 + 3]);
    });
  }
);

import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core';
import { getCompositeGlyphDrawLayers } from '@snowb/export-core/compositor-wasm';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { engine } from 'src/engine';
import { getImageGlyphPreview } from 'src/file/export/__tests__/atlas-fixture';

import { getGlyphList } from '../../../store/legend/glyph-store';
import { styleStore$ } from '../../../store/legend/stores/style-store';

import { buildCompositAtlases } from './atlas-fixture';

jest.mock('src/store/legend/actions/packing-actions', () => ({
  createStyleConfig: jest.fn(),
  toGlyphRenderConfig: jest.fn()
}));
jest.mock('src/store/legend/glyph-store', () => ({ getGlyphList: jest.fn() }));
jest.mock('src/store/legend/project-store', () => ({ projectStore$: { current: { text: { get: jest.fn() } } } }));
jest.mock('src/store/legend/stores/style-store', () => ({ styleStore$: { style: { get: jest.fn() } } }));
jest.mock('src/store/legend/stores/style-setter-factory', () => ({ getPatternImage: jest.fn() }));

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
    jest.mocked(getImageGlyphPreview).mockImplementation(engine().renderImage);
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
    expect(layers).toHaveLength(commands.length);
    commands.forEach((command, i) => {
      const { width, height, pixels } = unpackGlyphPixels(command.pixels);
      const { x, y } = layers[i];
      expect(layers[i]).toMatchObject({ width, height });
      for (let row = 0; row < height; row++) {
        const start = ((y + row) * result.atlas.width + x) * 4;
        expect(result.atlasPixels[0].subarray(start, start + width * 4)).toEqual(
          pixels.subarray(row * width * 4, (row + 1) * width * 4)
        );
      }
      expect(layers[i]).toMatchObject({ sprite: i, xOffset: 6 + command.xOffset, yOffset: 6 + command.yOffset });
      expect(result.tints.get(expected[i])?.get(i)).toBe(command.intrinsicColor ? undefined : command.tint);
      if (command.kind === 'innerShadow' && flags === 8)
        expect(pixels[3]).toBeGreaterThan(pixels[(6 * width + 6) * 4 + 3]);
    });
  }
);

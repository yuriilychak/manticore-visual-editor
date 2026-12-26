import { expect, jest, test } from '@jest/globals';

import { ImageEffectFlag } from '../../enums';
import { ImageGlyphCache } from '../../imageGlyphCache';
import type { IImageGlyphRenderer, Resources, StyleData } from '../../types';

const buildImageGlyphPreview = jest.fn<IImageGlyphRenderer['render']>();
const getPatternImage = jest.fn<Resources['getPatternImage']>();

const { getPreview: getImageGlyphPreview } = new ImageGlyphCache(buildImageGlyphPreview, getPatternImage);

test('shares in-flight previews only for matching source, scale and enabled settings', async () => {
  const canvas = { width: 3, height: 2 } as OffscreenCanvas;
  const style = { fill: { type: 0, color: '#123' } } as StyleData;
  const result = { canvas, padding: 0, binary: new Uint8Array([1]) };
  jest.mocked(buildImageGlyphPreview).mockResolvedValue(result);
  const first = getImageGlyphPreview(canvas, 0, style);
  expect(getImageGlyphPreview(canvas, 0, style)).toBe(first);
  expect(await first).toBe(result);
  const filled = getImageGlyphPreview(canvas, ImageEffectFlag.FILL, style);
  expect(filled).not.toBe(first);
  style.fill.color = '#456';
  expect(getImageGlyphPreview(canvas, ImageEffectFlag.FILL, style)).not.toBe(filled);
  expect(getImageGlyphPreview(canvas, 0, style)).toBe(first);
  expect(getImageGlyphPreview(canvas, 0, style, 0.5)).not.toBe(first);
});

test('retries after a failed glyph build', async () => {
  const canvas = { width: 1, height: 1 } as OffscreenCanvas;
  const style = {} as StyleData;
  const result = { canvas, padding: 0, binary: new Uint8Array([1]) };
  jest.mocked(buildImageGlyphPreview).mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(result);
  await expect(getImageGlyphPreview(canvas, 0, style)).rejects.toThrow('failed');
  await expect(getImageGlyphPreview(canvas, 0, style)).resolves.toBe(result);
});

test('a large rendered canvas is evicted even when its basic raster is small', async () => {
  const raw = { width: 1, height: 1 } as OffscreenCanvas;
  const canvas = { width: 4096, height: 4096 } as OffscreenCanvas;
  const style = {} as StyleData;
  jest.mocked(buildImageGlyphPreview).mockResolvedValue({ canvas, padding: 0, binary: new Uint8Array([1]) });
  const first = getImageGlyphPreview(raw, 0, style);
  await first;
  expect(getImageGlyphPreview(raw, 0, style)).not.toBe(first);
});

test('replacing the selected pattern invalidates previews even for the same URL', async () => {
  const raw = { width: 1, height: 1 } as OffscreenCanvas;
  const style = { fill: { type: 2 } } as StyleData;
  jest.mocked(buildImageGlyphPreview).mockResolvedValue({ canvas: raw, padding: 0, binary: new Uint8Array([1]) });
  jest.mocked(getPatternImage).mockReturnValue({ src: 'tile' } as HTMLImageElement);
  const first = getImageGlyphPreview(raw, ImageEffectFlag.FILL, style);
  expect(getImageGlyphPreview(raw, ImageEffectFlag.FILL, style)).toBe(first);
  jest.mocked(getPatternImage).mockReturnValue({ src: 'tile' } as HTMLImageElement);
  const second = getImageGlyphPreview(raw, ImageEffectFlag.FILL, style);
  expect(second).not.toBe(first);
  await Promise.all([first, second]);
});

test('separate cache instances do not share a pending render for the same canvas', async () => {
  const raw = { width: 1, height: 1 } as OffscreenCanvas;
  const style = {} as StyleData;
  const render = jest.fn<IImageGlyphRenderer['render']>().mockResolvedValue({
    canvas: raw,
    padding: 0,
    binary: new Uint8Array([1])
  });
  const first = new ImageGlyphCache(render, getPatternImage);
  const second = new ImageGlyphCache(render, getPatternImage);
  await Promise.all([first.getPreview(raw, 0, style), second.getPreview(raw, 0, style)]);
  expect(render).toHaveBeenCalledTimes(2);
});

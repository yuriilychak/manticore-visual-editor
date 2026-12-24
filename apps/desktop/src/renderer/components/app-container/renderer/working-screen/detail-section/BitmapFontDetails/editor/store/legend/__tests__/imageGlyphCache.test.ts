import { expect, jest, test } from '@jest/globals';

import { getImageGlyphPreview } from '../imageGlyphCache';
import { IMAGE_FILL } from '../imageGlyphEffects';
import { renderImageGlyphInWorker } from '../imageGlyphWorker';
import type { StyleData } from '../stores/styleStore';

jest.mock('../imageGlyphEffects', () => ({
  IMAGE_FILL: 1,
  IMAGE_STROKE: 2,
  IMAGE_SHADOW: 4,
  IMAGE_INNER_SHADOW: 8
}));
jest.mock('../imageGlyphWorker', () => ({ renderImageGlyphInWorker: jest.fn() }));
jest.mock('../stores/styleSetterFactory', () => ({ getPatternImage: jest.fn() }));

test('shares in-flight previews only for matching source, scale and enabled settings', async () => {
  const canvas = { width: 3, height: 2 } as OffscreenCanvas;
  const style = { fill: { type: 0, color: '#123' } } as StyleData;
  const result = { canvas, padding: 0, binary: new Uint8Array([1]) };
  jest.mocked(renderImageGlyphInWorker).mockResolvedValue(result);
  const first = getImageGlyphPreview(canvas, 0, style);
  expect(getImageGlyphPreview(canvas, 0, style)).toBe(first);
  expect(await first).toBe(result);
  const filled = getImageGlyphPreview(canvas, IMAGE_FILL, style);
  expect(filled).not.toBe(first);
  style.fill.color = '#456';
  expect(getImageGlyphPreview(canvas, IMAGE_FILL, style)).not.toBe(filled);
  expect(getImageGlyphPreview(canvas, 0, style)).toBe(first);
  expect(getImageGlyphPreview(canvas, 0, style, 0.5)).not.toBe(first);
});

test('retries after a failed glyph build', async () => {
  const canvas = { width: 1, height: 1 } as OffscreenCanvas;
  const style = {} as StyleData;
  const result = { canvas, padding: 0, binary: new Uint8Array([1]) };
  jest.mocked(renderImageGlyphInWorker).mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(result);
  await expect(getImageGlyphPreview(canvas, 0, style)).rejects.toThrow('failed');
  await expect(getImageGlyphPreview(canvas, 0, style)).resolves.toBe(result);
});

test('a large rendered canvas is evicted even when its basic raster is small', async () => {
  const raw = { width: 1, height: 1 } as OffscreenCanvas;
  const canvas = { width: 4096, height: 4096 } as OffscreenCanvas;
  const style = {} as StyleData;
  jest.mocked(renderImageGlyphInWorker).mockResolvedValue({ canvas, padding: 0, binary: new Uint8Array([1]) });
  const first = getImageGlyphPreview(raw, 0, style);
  await first;
  expect(getImageGlyphPreview(raw, 0, style)).not.toBe(first);
});

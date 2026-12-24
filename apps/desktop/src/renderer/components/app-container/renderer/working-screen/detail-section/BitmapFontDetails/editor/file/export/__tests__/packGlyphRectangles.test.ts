import { expect, jest, test } from '@jest/globals';

import { packAtlasPage } from '../../../utils/canvasComposition';

import { packGlyphRectangles } from '../packGlyphRectangles';

jest.mock('../../../utils/canvasComposition', () => ({ packAtlasPage: jest.fn() }));

test('uses positions and atlas returned from the combined Rust operation', async () => {
  const first = { pixels: new Uint8Array(4), width: 1, height: 1 };
  const second = { pixels: new Uint8Array(16), width: 2, height: 2 };
  const rectangles = [first, second].map((source, index) => ({
    page: 0,
    source,
    x: 0,
    y: 0,
    width: source.width + 4,
    height: source.height + 4,
    sourceX: 0,
    sourceY: 0,
    pixelWidth: source.width,
    pixelHeight: source.height,
    index
  }));
  const atlas = { width: 16, height: 16 } as OffscreenCanvas;
  jest.mocked(packAtlasPage).mockResolvedValue({
    atlas,
    pixels: new Uint8Array(1024),
    size: 16,
    positions: [
      { index: 1, x: 0, y: 0 },
      { index: 0, x: 6, y: 0 }
    ]
  });
  const result = await packGlyphRectangles(rectangles, ['Font']);
  expect(result.placed.map(({ index, x, y }) => [index, x, y])).toEqual([
    [1, 0, 0],
    [0, 6, 0]
  ]);
  expect(result.atlasPixels[0]).toHaveLength(1024);
  expect(result.largest).toBe(16);
  expect(result.atlases).toEqual([atlas]);
  expect(packAtlasPage).toHaveBeenCalledWith([
    { source: first, sourceX: 0, sourceY: 0, width: 1, height: 1 },
    { source: second, sourceX: 0, sourceY: 0, width: 2, height: 2 }
  ]);
});

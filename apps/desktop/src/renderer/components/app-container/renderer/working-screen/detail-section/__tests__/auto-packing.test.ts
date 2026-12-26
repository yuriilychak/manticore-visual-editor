import { expect, test } from '@jest/globals';
import {
  packAuto,
  packAutoDetailed,
  packRectangles,
  packRectanglesDetailed,
  tryPackAuto
} from 'maxrects-packer/rectangles';

test('automatic MaxRects packing fits a power-of-two square without overlaps', async () => {
  const rectangles = [
    { id: 1, width: 8, height: 8, x: 0, y: 0 },
    { id: 2, width: 8, height: 8, x: 0, y: 0 },
    { id: 3, width: 8, height: 8, x: 0, y: 0 },
    { id: 4, width: 8, height: 8, x: 0, y: 0 }
  ];

  const packed = await packAuto(rectangles);

  expect(packed).toHaveLength(rectangles.length);
  expect(packed.map(({ id }) => id).sort()).toEqual([1, 2, 3, 4]);
  packed.forEach((rectangle, index) => {
    expect(rectangle.x).toBeGreaterThanOrEqual(0);
    expect(rectangle.y).toBeGreaterThanOrEqual(0);
    expect(rectangle.x + rectangle.width).toBeLessThanOrEqual(16);
    expect(rectangle.y + rectangle.height).toBeLessThanOrEqual(16);
    packed.slice(index + 1).forEach((other) => {
      const overlaps =
        rectangle.x < other.x + other.width &&
        rectangle.x + rectangle.width > other.x &&
        rectangle.y < other.y + other.height &&
        rectangle.y + rectangle.height > other.y;
      expect(overlaps).toBe(false);
    });
  });
});

test('large atlas packing is deterministic and has no overlapping placements', async () => {
  const rectangles = Array.from({ length: 300 }, (_, id) => ({
    id,
    width: 12 + ((id * 37) % 76),
    height: 12 + ((id * 53) % 76)
  }));
  const packed = await packRectangles(rectangles, 2048, true);

  expect(packed).toHaveLength(rectangles.length);
  expect(await packRectangles(rectangles, 2048, true)).toEqual(packed);
  for (let i = 0; i < packed!.length; i++) {
    const a = packed![i];
    const aWidth = a.rotated ? a.height : a.width;
    const aHeight = a.rotated ? a.width : a.height;
    expect(a.x + aWidth).toBeLessThanOrEqual(2048);
    expect(a.y + aHeight).toBeLessThanOrEqual(2048);
    for (let j = i + 1; j < packed!.length; j++) {
      const b = packed![j];
      const bWidth = b.rotated ? b.height : b.width;
      const bHeight = b.rotated ? b.width : b.height;
      const overlaps = a.x < b.x + bWidth && a.x + aWidth > b.x && a.y < b.y + bHeight && a.y + aHeight > b.y;
      expect(overlaps).toBe(false);
    }
  }
});

test('fixed atlas packing rotates only when allowed and rejects invalid dimensions', async () => {
  expect(await packAuto([{ id: 0, x: 7, y: 9, width: 2, height: 3 }])).toEqual([
    { id: 0, x: 0, y: 0, width: 2, height: 3 }
  ]);
  const rectangles = [
    { id: 1, width: 6, height: 3 },
    { id: 2, width: 3, height: 6 }
  ];

  expect(await packRectangles(rectangles, 6, false)).toBeNull();
  const packed = await packRectangles(rectangles, 6, true);
  expect(packed).toHaveLength(2);
  expect(packed?.some(({ rotated }) => rotated)).toBe(true);
  await expect(packRectangles([{ id: 3, width: 4097, height: 1 }], 6)).rejects.toThrow('1 to 4096');
  await expect(packRectangles([{ id: 3, width: 0, height: 1 }], 6)).rejects.toThrow('1 to 4096');
  await expect(packRectangles([{ id: 3, width: 1, height: 1 }], 5000)).rejects.toThrow('1 to 4096');
  await expect(packAuto(Array.from({ length: 32769 }, () => ({ x: 0, y: 0, width: 1, height: 1 })))).rejects.toThrow(
    '32768 rectangles'
  );
});

test('12-bit fields preserve 4096-pixel dimensions and large placement coordinates', async () => {
  const packed = await packRectangles(
    [
      { id: 1, width: 4096, height: 3000 },
      { id: 2, width: 4096, height: 1 }
    ],
    4096,
    false
  );
  expect(packed).toEqual([
    { id: 1, width: 4096, height: 3000, x: 0, y: 0, rotated: false },
    { id: 2, width: 4096, height: 1, x: 0, y: 3000, rotated: false }
  ]);
  expect(
    await tryPackAuto([
      { id: 1, x: 0, y: 0, width: 4096, height: 4096 },
      { id: 2, x: 0, y: 0, width: 1, height: 1 }
    ])
  ).toBeNull();
  const partial = await packAutoDetailed([
    { id: 1, x: 0, y: 0, width: 4096, height: 4096 },
    { id: 2, x: 0, y: 0, width: 1, height: 1 }
  ]);
  expect(partial.overflow).toBe(true);
  expect(partial.rectangles.map(({ id }) => id)).toEqual([1]);
  const fixed = await packRectanglesDetailed(
    [
      { id: 1, width: 3, height: 3 },
      { id: 2, width: 2, height: 2 },
      { id: 3, width: 1, height: 1 }
    ],
    4,
    false
  );
  expect(fixed.overflow).toBe(true);
  expect(fixed.rectangles.map(({ id }) => id)).toEqual([1, 3]);
});

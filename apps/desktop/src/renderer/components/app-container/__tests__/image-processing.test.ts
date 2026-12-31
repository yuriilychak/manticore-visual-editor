import { expect, test } from '@jest/globals';
import {
  createQuadPolygonSettings,
  deserializeProjectImagePolygonSettings,
  serializeProjectImagePolygonSettings
} from '@manticore/project/image-polygon-settings';

import { inspectPixels } from '../image-alpha';
import { mapImages } from '../map-images';

test('measures transparency inside the crop and preserves it in saved settings', () => {
  const pixels = { width: 4, height: 1, data: new Uint8ClampedArray(16) } as ImageData;
  pixels.data[7] = pixels.data[11] = 255;
  const result = inspectPixels(pixels, 1);
  expect(result).toEqual({ crop: { x: 1, y: 0, width: 2, height: 1 }, cropHasTransparency: false });
  const settings = createQuadPolygonSettings(
    { ...result, alphaThreshold: 1, maxPointCount: 256, minimalDistance: 8, polygonsApplied: false },
    { format: 'png', width: 4, height: 1 }
  );
  expect(
    deserializeProjectImagePolygonSettings(serializeProjectImagePolygonSettings(settings)).cropHasTransparency
  ).toBe(false);
  pixels.data[7] = 128;
  expect(inspectPixels(pixels, 1).cropHasTransparency).toBe(true);
  pixels.data.fill(0);
  expect(inspectPixels(pixels, 1)).toEqual({ crop: { x: 0, y: 0, width: 4, height: 1 }, cropHasTransparency: true });
});

test('limits simultaneous image jobs and keeps the original ordering', async () => {
  let active = 0;
  let peak = 0;
  const results = await mapImages(
    [1, 2, 3, 4, 5],
    async (id) => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, id === 1 ? 10 : 0));
      active--;
      return id;
    },
    2
  );
  expect(peak).toBe(2);
  expect(results).toEqual([1, 2, 3, 4, 5]);
});

test('waits for in-flight decodes before reporting failure', async () => {
  const done: number[] = [];
  await expect(
    mapImages(
      [1, 2, 3],
      async (id) => {
        if (id === 1) throw new Error('invalid image');
        await Promise.resolve();
        done.push(id);
      },
      2
    )
  ).rejects.toThrow('invalid image');
  expect(done).toEqual([2]);
});

import { expect, jest, test } from '@jest/globals';
import { deserializeProjectImagePolygonSettings } from '@manticore/project/image-polygon-settings';

import { ImportAssetsSession } from '../import-assets-session';

const mockClose = jest.fn();
jest.mock('image-polygonizer', () => ({
  ImagePolygonizer: class {
    async importImages() {
      return [{ type: 'png', src: { width: 4, height: 4, close: mockClose } }];
    }
  }
}));
jest.mock('../../../inspect-alpha', () => ({
  inspectAlpha: async () => ({ crop: { x: 1, y: 1, width: 2, height: 2 }, cropHasTransparency: false })
}));

test('releases imported bitmaps before submission and keeps the cropped transparency metadata', async () => {
  const session = new ImportAssetsSession();
  await session.importImages([{ content: new ArrayBuffer(0), type: 'image/png', name: 'a.png', path: 'a.png' }]);
  expect(mockClose).toHaveBeenCalledTimes(1);
  const bytes = session.getAsset('a.png').polygonSettings!;
  expect(deserializeProjectImagePolygonSettings(bytes)).toMatchObject({
    crop: { x: 1, y: 1, width: 2, height: 2 },
    cropHasTransparency: false
  });
  session.remove('a.png');
  expect(session.getAsset('a.png')).toEqual({ filePath: 'a.png' });
});

test('mixed batches use prepared PNGs directly and match fallback images by path', async () => {
  const session = new ImportAssetsSession();
  const previous = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:native' });
  try {
    const png = { content: new ArrayBuffer(1), name: 'native.png', type: 'image/png', path: 'native.png' };
    const polygonSettings = Uint8Array.of(1, 2);
    const result = await session.importImages([{ ...png, polygonSettings }, { ...png, path: 'fallback.png' }]);
    expect(result).toEqual({ 'native.png': 'blob:native' });
    expect(session.getAsset('native.png').polygonSettings).toBe(polygonSettings);
    expect(session.getAsset('fallback.png').polygonSettings).toBeDefined();
  } finally {
    if (previous) Object.defineProperty(URL, 'createObjectURL', previous);
    else Reflect.deleteProperty(URL, 'createObjectURL');
  }
});

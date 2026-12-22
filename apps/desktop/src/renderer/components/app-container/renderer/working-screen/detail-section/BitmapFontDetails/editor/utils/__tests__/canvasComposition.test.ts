import { expect, jest, test } from '@jest/globals';

import { packAtlasPage } from '../canvasComposition';

const posted: unknown[] = [];

jest.mock(
  '../../workers/CanvasComposition.worker?worker',
  () => ({
    __esModule: true,
    default: class {
      postMessage(message: unknown) {
        posted.push(message);
      }
    }
  }),
  { virtual: true }
);

test('crops pixel sources before sending them to the packing worker', () => {
  const source = {
    width: 3,
    height: 2,
    pixels: new Uint8Array([10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255, 50, 0, 0, 255, 60, 0, 0, 255])
  };
  void packAtlasPage([{ source, sourceX: 1, sourceY: 0, width: 2, height: 2 }]);
  expect(posted).toHaveLength(1);
  expect(posted[0]).toEqual({
    id: 1,
    sources: [
      {
        width: 2,
        height: 2,
        pixels: new Uint8Array([20, 0, 0, 255, 30, 0, 0, 255, 50, 0, 0, 255, 60, 0, 0, 255])
      }
    ]
  });
});

import { expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';

test('writes RGBA pixel sources directly into the atlas canvas', async () => {
  const posted: Array<{ id: number; bitmap: ReturnType<typeof createCanvas> }> = [];
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    value: function (width: number, height: number) {
      const canvas = createCanvas(width, height);
      Object.assign(canvas, { transferToImageBitmap: () => canvas });
      return canvas;
    }
  });
  Object.defineProperty(self, 'postMessage', {
    configurable: true,
    value: (result: { id: number; bitmap: ReturnType<typeof createCanvas> }) => posted.push(result)
  });
  await import('../CanvasComposition.worker');
  const handler = (self as unknown as { onmessage: (event: MessageEvent) => void }).onmessage;
  handler({
    data: {
      id: 7,
      width: 4,
      height: 4,
      sources: [{ width: 2, height: 1, pixels: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]) }],
      commands: [{ source: 0, sx: 0, sy: 0, sw: 2, sh: 1, dx: 1, dy: 2, dw: 2, dh: 1 }]
    }
  } as MessageEvent);
  expect(posted[0].id).toBe(7);
  const pixels = posted[0].bitmap.getContext('2d').getImageData(1, 2, 2, 1).data;
  expect(Array.from(pixels)).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
});

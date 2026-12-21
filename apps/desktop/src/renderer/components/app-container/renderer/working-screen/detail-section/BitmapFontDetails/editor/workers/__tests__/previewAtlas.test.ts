import { expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';

import { packAndRenderPreview } from '../previewAtlas';

test('packs glyphs and draws their pixels into one atlas', async () => {
  const originalOffscreenCanvas = globalThis.OffscreenCanvas;
  class TestOffscreenCanvas {
    private canvas;
    constructor(
      public width: number,
      public height: number
    ) {
      this.canvas = createCanvas(width, height);
    }
    getContext() {
      return this.canvas.getContext('2d');
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: TestOffscreenCanvas });
  try {
    const red = createCanvas(2, 2);
    red.getContext('2d').fillStyle = '#ff0000';
    red.getContext('2d').fillRect(0, 0, 2, 2);
    const blue = createCanvas(2, 2);
    blue.getContext('2d').fillStyle = '#0000ff';
    blue.getContext('2d').fillRect(0, 0, 2, 2);
    const { rectangles, canvas } = await packAndRenderPreview({
      rectangles: [
        { letter: 'A', x: 0, y: 0, width: 4, height: 4 },
        { letter: 'B', x: 0, y: 0, width: 4, height: 4 }
      ],
      sources: [red, blue] as unknown as ImageBitmap[],
      draws: [
        { source: 0, sx: 0, sy: 0, sw: 2, sh: 2, dw: 2, dh: 2 },
        { source: 1, sx: 0, sy: 0, sw: 2, sh: 2, dw: 2, dh: 2 }
      ],
      padding: 1
    });
    expect(canvas.width).toBe(8);
    expect(canvas.height).toBe(8);
    expect(rectangles).toHaveLength(2);
    const context = canvas.getContext('2d')!;
    for (const rectangle of rectangles) {
      const pixel = context.getImageData(rectangle.x + 1, rectangle.y + 1, 1, 1).data;
      expect(Array.from(pixel)).toEqual(rectangle.letter === 'A' ? [255, 0, 0, 255] : [0, 0, 255, 255]);
    }
  } finally {
    Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: originalOffscreenCanvas });
  }
});

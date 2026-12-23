import { expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { rasterizePreviewSources } from '../previewAtlas';
import { decodePreviewPlacements, encodePreviewPlacements } from '../previewAtlasBinary';

test('rejects malformed binary preview placements', () => {
  const bytes = encodePreviewPlacements([{ index: 1, x: 0, y: 0 }]);
  expect(() => decodePreviewPlacements(bytes, [{ x: 0, y: 0, width: 4, height: 4 }]))
    .toThrow('Invalid preview placement index');
});

test('rasterizes glyph sources as packed RGBA inputs for the Rust atlas worker', () => {
  const originalOffscreenCanvas = globalThis.OffscreenCanvas;
  class TestOffscreenCanvas {
    private canvas;
    constructor(public width: number, public height: number) {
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
    const glyphs = rasterizePreviewSources(
      [{ x: 0, y: 0, width: 4, height: 4 }],
      [{ source: 0, sx: 0, sy: 0, sw: 2, sh: 2, dw: 2, dh: 2 }],
      1,
      [red] as unknown as OffscreenCanvas[]
    );
    expect(unpackGlyphPixels(glyphs[0])).toEqual({
      width: 2,
      height: 2,
      pixels: new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255])
    });
  } finally {
    Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: originalOffscreenCanvas });
  }
});

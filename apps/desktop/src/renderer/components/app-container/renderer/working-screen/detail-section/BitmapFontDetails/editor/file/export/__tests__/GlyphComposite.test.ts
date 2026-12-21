import { expect, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { CompositeGlyphEffect } from '@snowb/export-core';

import { GlyphComposite } from '../GlyphComposite';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });

test('bakes tinted layers in order at their glyph offsets', () => {
  const mask = createCanvas(1, 1);
  mask.getContext('2d').fillStyle = '#fff';
  mask.getContext('2d').fillRect(0, 0, 1, 1);
  const composite = new GlyphComposite(
    3,
    1,
    new Map([
      [CompositeGlyphEffect.Shadow, new Map([[0, '#0000ff']])],
      [CompositeGlyphEffect.Fill, new Map([[0, '#ff0000']])]
    ])
  );
  const pixels = new Uint8Array(mask.getContext('2d').getImageData(0, 0, 1, 1).data);
  composite.add(
    CompositeGlyphEffect.Shadow,
    { sprite: 0, x: 0, y: 0, width: 1, height: 1, xOffset: 0, yOffset: 0 },
    pixels
  );
  composite.add(
    CompositeGlyphEffect.Fill,
    { sprite: 0, x: 0, y: 0, width: 1, height: 1, xOffset: 1, yOffset: 0 },
    pixels
  );
  expect([...composite.effects.keys()]).toEqual([CompositeGlyphEffect.Shadow, CompositeGlyphEffect.Fill]);
  expect(Array.from(composite.bake())).toEqual([0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 0, 0]);
});

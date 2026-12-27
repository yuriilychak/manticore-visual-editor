import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';
import { CompositeGlyphEffect, CompositeGlyphLayer } from '@snowb/export-core';

import { GlyphComposite } from './glyph-composite';
import { legacyGlyphBake } from './legacy-glyph-bake';

jest.mock('@snowb/export-core/compositor-wasm', () => ({}));

test('stores layer coordinates in Uint16 words and preserves signed fractional offsets', () => {
  const layer = new CompositeGlyphLayer({
    sprite: 7,
    x: 12,
    y: 34,
    width: 56,
    height: 78,
    xOffset: -2.5,
    yOffset: 0.5
  });
  expect(layer.toObject()).toEqual({
    sprite: 7,
    x: 12,
    y: 34,
    width: 56,
    height: 78,
    xOffset: -2.5,
    yOffset: 0.5
  });
  layer.x = 4096;
  expect(layer.clone().x).toBe(4096);
  expect(() => {
    layer.x = 65536;
  }).toThrow(RangeError);
});

test('bakes tinted layers in order at their glyph offsets', () => {
  const composite = new GlyphComposite(
    3,
    1,
    new Map([
      [CompositeGlyphEffect.Shadow, new Map([[0, 0x0000ffff]])],
      [CompositeGlyphEffect.Fill, new Map([[0, 0xff0000ff]])]
    ])
  );
  const pixels = new Uint8Array([255, 255, 255, 255]);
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
  expect(Array.from(legacyGlyphBake(composite))).toEqual([0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 0, 0]);
});

test('composites translucent front pixels over opaque back pixels', () => {
  const composite = new GlyphComposite(1, 1, new Map([[CompositeGlyphEffect.Fill, new Map([[1, 0xff000080]])]]));
  composite.add(
    CompositeGlyphEffect.Image,
    { sprite: 0, x: 0, y: 0, width: 1, height: 1, xOffset: 0, yOffset: 0 },
    new Uint8Array([0, 0, 255, 255])
  );
  composite.add(
    CompositeGlyphEffect.Fill,
    { sprite: 1, x: 0, y: 0, width: 1, height: 1, xOffset: 0, yOffset: 0 },
    new Uint8Array([255, 255, 255, 255])
  );
  const [red, green, blue, alpha] = legacyGlyphBake(composite);
  expect(red).toBeGreaterThanOrEqual(127);
  expect(red).toBeLessThanOrEqual(128);
  expect(green).toBe(0);
  expect(blue).toBeGreaterThanOrEqual(127);
  expect(blue).toBeLessThanOrEqual(128);
  expect(alpha).toBe(255);
});

test('rounds fractional offsets to the nearest output pixel', () => {
  const composite = new GlyphComposite(2, 1);
  composite.add(
    CompositeGlyphEffect.Fill,
    { sprite: 0, x: 0, y: 0, width: 1, height: 1, xOffset: 0.5, yOffset: 0 },
    new Uint8Array([255, 0, 0, 255])
  );
  const pixels = legacyGlyphBake(composite);
  expect(pixels[3]).toBe(0);
  expect(pixels[7]).toBe(255);
});

test('matches canvas composition for a translucent tint at a fractional offset', () => {
  const composite = new GlyphComposite(3, 2, new Map([[CompositeGlyphEffect.Fill, new Map([[1, 0xff000080]])]]));
  const blue = new Uint8Array([
    0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255
  ]);
  const white = new Uint8Array([255, 255, 255, 255]);
  composite.add(
    CompositeGlyphEffect.Image,
    { sprite: 0, x: 0, y: 0, width: 3, height: 2, xOffset: 0, yOffset: 0 },
    blue
  );
  composite.add(
    CompositeGlyphEffect.Fill,
    { sprite: 1, x: 0, y: 0, width: 1, height: 1, xOffset: 0.5, yOffset: 0.5 },
    white
  );

  const reference = createCanvas(3, 2);
  const context = reference.getContext('2d');
  const base = createCanvas(3, 2);
  const baseContext = base.getContext('2d');
  const basePixels = baseContext.createImageData(3, 2);
  basePixels.data.set(blue);
  baseContext.putImageData(basePixels, 0, 0);
  context.drawImage(base, 0, 0);
  const tint = createCanvas(1, 1);
  const tintContext = tint.getContext('2d');
  tintContext.fillStyle = 'rgba(255,0,0,0.5)';
  tintContext.fillRect(0, 0, 1, 1);
  context.drawImage(tint, 0.5, 0.5);
  const expected = context.getImageData(0, 0, 3, 2).data;
  const actual = legacyGlyphBake(composite);
  for (let index = 0; index < expected.length; index++) {
    expect(Math.abs(actual[index] - expected[index])).toBeLessThanOrEqual(2);
  }
});

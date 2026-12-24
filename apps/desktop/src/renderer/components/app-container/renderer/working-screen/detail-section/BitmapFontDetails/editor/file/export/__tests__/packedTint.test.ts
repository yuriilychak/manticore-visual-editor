import { expect, test } from '@jest/globals';

import { packTint, tintToCss } from '../packedTint';

test('packs CSS tint colors into RGBA bytes', () => {
  expect(packTint('#f00')).toBe(0xff0000ff);
  expect(packTint('rgba(255,0,0,0.5)')).toBe(0xff000080);
  expect(packTint('#1234')).toBe(0x11223344);
  expect(packTint('transparent')).toBe(0);
  expect(tintToCss(0x0000ffff)).toBe('#0000ffff');
});

test('normalizes CSS tints for Rust without rasterizing a swatch', () => {
  expect(packTint('rebeccapurple')).toBe(0x663399ff);
  expect(packTint('hsl(120 100% 50% / 50%)')).toBe(0x00ff0080);
  expect(packTint('rgb(0 128 255 / 20%)')).toBe(0x0080ff33);
  expect(() => packTint('var(--unknown)')).toThrow('Unsupported glyph tint');
  expect(() => packTint('not-a-color')).toThrow('Unsupported glyph tint');
});

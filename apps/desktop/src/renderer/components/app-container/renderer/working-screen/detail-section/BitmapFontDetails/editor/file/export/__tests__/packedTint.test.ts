import { expect, test } from '@jest/globals';

import { packTint, tintToCss } from '../packedTint';

test('packs CSS tint colors into RGBA bytes', () => {
  expect(packTint('#f00')).toBe(0xff0000ff);
  expect(packTint('rgba(255,0,0,0.5)')).toBe(0xff000080);
  expect(packTint('#1234')).toBe(0x11223344);
  expect(packTint('transparent')).toBe(0);
  expect(tintToCss(0x0000ffff)).toBe('#0000ffff');
});

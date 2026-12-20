import { expect, test } from '@jest/globals';

import { normalizeFontSource } from '../BitmapFontDetails/editor/app/normalizeFontSource';

test('normalizes sliced IPC font bytes and unwraps EOT font data', () => {
  const sfnt = new Uint8Array([0, 1, 0, 0, 7, 8]);
  const backed = new Uint8Array([99, ...sfnt, 88]);
  expect(new Uint8Array(normalizeFontSource(backed.subarray(1, 7)))).toEqual(sfnt);

  const eot = new Uint8Array(8 + sfnt.length);
  new DataView(eot.buffer).setUint32(4, sfnt.length, true);
  eot.set(sfnt, 8);
  expect(new Uint8Array(normalizeFontSource(eot.buffer))).toEqual(sfnt);
  expect(() => normalizeFontSource(new Uint8Array([1, 2, 3, 4]))).toThrow('Unsupported or invalid font source.');
});

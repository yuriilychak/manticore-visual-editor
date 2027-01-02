import { expect, test } from '@jest/globals';

import { isAssetName, isU16, isU32 } from '../validation';

test('asset names allow 1–32 printable ASCII characters and an explicitly empty root name', () => {
  expect(isAssetName(' ~')).toBe(true);
  expect(isAssetName('A'.repeat(32))).toBe(true);
  expect(isAssetName('', true)).toBe(true);
  for (const value of ['', 'A'.repeat(33), 'é', 'a\n', 'a\r', 'a\b', 'a\t', '\x7f', null, 1]) {
    expect(isAssetName(value)).toBe(false);
  }
});

test.each([
  { validate: isU16, max: 0xffff },
  { validate: isU32, max: 0xffffffff }
])('unsigned integers include both endpoints up to $max', ({ validate, max }) => {
  expect(validate(0)).toBe(true);
  expect(validate(max)).toBe(true);
  for (const value of [-1, 1.5, max + 1, NaN, Infinity, '1', null, undefined]) {
    expect(validate(value)).toBe(false);
  }
});

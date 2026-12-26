import { expect, test } from '@jest/globals';

import { LegacyTrueTypeBuilder } from '../../LegacyTrueTypeBuilder';

test('repacks overlapping legacy tables and repairs cmap and kern headers', () => {
  const source = new Uint8Array(114);
  const view = new DataView(source.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, 3);
  const entries = [
    { tag: 0x68656164, offset: 60, length: 12 },
    { tag: 0x636d6170, offset: 70, length: 20 },
    { tag: 0x6b65726e, offset: 90, length: 24 }
  ];
  entries.forEach(({ tag, offset, length }, index) => {
    view.setUint32(12 + index * 16, tag);
    view.setUint32(12 + index * 16 + 8, offset);
    view.setUint32(12 + index * 16 + 12, length);
  });
  view.setUint16(72, 1); // cmap subtable count
  view.setUint32(78, 12); // cmap subtable offset
  view.setUint16(82, 0); // cmap format 0
  view.setUint16(86, 1); // invalid cmap language
  view.setUint16(92, 1); // kern subtable count
  view.setUint16(94, 0);
  view.setUint16(96, 20);
  view.setUint16(98, 1);
  view.setUint16(100, 1); // one pair

  const repaired = new LegacyTrueTypeBuilder(source).build()!;
  const result = new DataView(repaired.buffer);
  const offsets = entries.map((_, index) => result.getUint32(12 + index * 16 + 8));
  expect(offsets[1]).toBeGreaterThanOrEqual(offsets[0] + 12);
  expect(offsets[2]).toBeGreaterThanOrEqual(offsets[1] + 20);
  expect(result.getUint16(offsets[1] + 16)).toBe(0);
  expect(result.getUint16(offsets[2] + 12)).toBe(6);
  expect(result.getUint16(offsets[2] + 14)).toBe(0);
  expect(result.getUint16(offsets[2] + 16)).toBe(0);
});

test('builds independent copies from a byte range and recalculates aligned offsets and checksums', () => {
  const source = new Uint8Array(80).subarray(5, 64);
  const input = new DataView(source.buffer, source.byteOffset, source.byteLength);
  input.setUint32(0, 0x74727565); // true
  input.setUint16(4, 2);
  input.setUint32(12, 0x6e616d65); // name
  input.setUint32(20, 44);
  input.setUint32(24, 3);
  input.setUint32(28, 0x68656164); // head
  input.setUint32(36, 47);
  input.setUint32(40, 12);
  source.set([0xab, 0xcd, 0xef], 44);
  input.setUint32(55, 0x12345678);
  const original = source.slice();

  const builder = new LegacyTrueTypeBuilder(source);
  const first = builder.build()!;
  const second = builder.build()!;
  expect(source).toEqual(original);
  expect(second).toEqual(first);
  expect(second.buffer).not.toBe(first.buffer);

  const output = new DataView(first.buffer);
  expect(output.getUint32(0)).toBe(0x74727565);
  expect(output.getUint32(16)).toBe(0xabcdef00);
  expect(output.getUint32(32)).toBe(0); // head checksum excludes checkSumAdjustment
  expect(output.getUint32(36)).toBe(48);
  let sum = 0;
  for (let offset = 0; offset < first.length; offset += 4) sum += output.getUint32(offset);
  expect(sum >>> 0).toBe(0xb1b0afba);
});

test('rejects a missing, undersized or out-of-bounds head table', () => {
  const source = new Uint8Array(40);
  const input = new DataView(source.buffer);
  input.setUint32(0, 0x00010000);
  input.setUint16(4, 1);
  input.setUint32(20, 28);
  input.setUint32(24, 12);
  expect(new LegacyTrueTypeBuilder(source).build()).toBeNull();

  input.setUint32(12, 0x68656164);
  expect(new LegacyTrueTypeBuilder(source.subarray(0, 39)).build()).toBeNull();
  input.setUint32(24, 8);
  expect(new LegacyTrueTypeBuilder(source).build()).toBeNull();
});

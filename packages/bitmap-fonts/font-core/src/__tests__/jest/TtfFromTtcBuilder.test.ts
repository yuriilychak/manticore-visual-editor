import { expect, test } from '@jest/globals';

import { TtfFromTtcBuilder } from '../../TtfFromTtcBuilder';

function collection() {
  const bytes = Buffer.alloc(68);
  bytes.write('ttcf');
  bytes.writeUInt32BE(0x00010000, 4);
  bytes.writeUInt32BE(1, 8);
  bytes.writeUInt32BE(16, 12);
  bytes.write('OTTO', 16);
  bytes.writeUInt16BE(2, 20);

  // Two tables with unaligned lengths and a gap before the second payload.
  bytes.write('name', 28);
  bytes.writeUInt32BE(60, 36);
  bytes.writeUInt32BE(3, 40);
  bytes.write('post', 44);
  bytes.writeUInt32BE(64, 52);
  bytes.writeUInt32BE(2, 56);
  bytes.set([1, 2, 3, 99, 4, 5], 60);
  return bytes;
}

test('rewrites table offsets and pads each standalone table to four bytes', () => {
  const result = Buffer.from(new TtfFromTtcBuilder(collection().buffer).build());
  expect(result.toString('ascii', 0, 4)).toBe('OTTO');
  expect(result.readUInt16BE(6)).toBe(32);
  expect(result.readUInt16BE(8)).toBe(1);
  expect(result.readUInt16BE(10)).toBe(0);
  expect(result.readUInt32BE(20)).toBe(44);
  expect(result.readUInt32BE(36)).toBe(48);
  expect([...result.subarray(44)]).toEqual([1, 2, 3, 0, 4, 5, 0, 0]);
});

test('recognizes a TTC signature and rejects standalone fonts and short buffers', () => {
  const source = collection().buffer;
  expect(TtfFromTtcBuilder.isTtcFile(source)).toBe(true);
  expect(TtfFromTtcBuilder.isTtcFile(new ArrayBuffer(0))).toBe(false);
  expect(TtfFromTtcBuilder.isTtcFile(source.slice(0, 3))).toBe(false);

  const standalone = new TtfFromTtcBuilder(source).build();
  expect(TtfFromTtcBuilder.isTtcFile(standalone)).toBe(false);
  expect(() => new TtfFromTtcBuilder(standalone).build()).toThrow('Not a TTC file');
});

test('selects the requested face and rewrites collection-relative table offsets', () => {
  const source = Buffer.alloc(100);
  source.write('ttcf');
  source.writeUInt32BE(0x00010000, 4);
  source.writeUInt32BE(2, 8);
  for (const [index, offset] of [20, 48].entries()) {
    source.writeUInt32BE(offset, 12 + index * 4);
    source.writeUInt32BE(0x00010000, offset);
    source.writeUInt16BE(1, offset + 4);
    source.write('name', offset + 12);
    source.writeUInt32BE(76 + index * 12, offset + 20);
    source.writeUInt32BE(12, offset + 24);
  }
  source.write('Regular', 76);
  source.write('Bold', 88);

  const regular = Buffer.from(new TtfFromTtcBuilder(source.buffer).build());
  const bold = Buffer.from(new TtfFromTtcBuilder(source.buffer, 1).build());
  expect(regular.readUInt32BE(0)).toBe(0x00010000);
  expect(regular.readUInt16BE(4)).toBe(1);
  expect(regular.readUInt32BE(20)).toBe(28);
  expect(bold.readUInt32BE(20)).toBe(28);
  expect(regular.toString('ascii', 28, 35)).toBe('Regular');
  expect(bold.toString('ascii', 28, 32)).toBe('Bold');
});

test.each([-1, 0.5, 1])('rejects invalid face index %s', (index) => {
  expect(() => new TtfFromTtcBuilder(collection().buffer, index).build()).toThrow('out of range');
});

test('rejects tables that extend beyond the supplied view even when the buffer is larger', () => {
  const truncated = new DataView(collection().buffer, 0, 65);
  expect(() => new TtfFromTtcBuilder(truncated).build()).toThrow('TTC table extends beyond the collection.');
});

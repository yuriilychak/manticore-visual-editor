import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { FontSourceBuilder } from '../../FontSourceBuilder';

const FONT = readFileSync(
  resolve(__dirname, '../../../../../project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf')
);

test('reads only the supplied IPC slice and prefers the full name over the fallback', () => {
  const backed = new Uint8Array(FONT.length + 2);
  backed.set(FONT, 1);
  const parsed = new FontSourceBuilder(backed.subarray(1, -1), 'Fallback').build();
  expect(Buffer.from(parsed.font).equals(FONT)).toBe(true);
  expect(parsed.family).toBe('Noto Sans Lycian Regular');
  expect(parsed.defaultVariationSettings).toEqual({});
});

test('unwraps EOT before parsing the font', () => {
  const eot = new Uint8Array(8 + FONT.length);
  new DataView(eot.buffer).setUint32(4, FONT.length, true);
  eot.set(FONT, 8);
  expect(Buffer.from(new FontSourceBuilder(eot.buffer).build().font).equals(FONT)).toBe(true);
});

test('extracts the first face from a sliced TTC before parsing', () => {
  const headerSize = 20;
  const collection = Buffer.alloc(1 + headerSize + FONT.length).subarray(1);
  collection.write('ttcf');
  collection.writeUInt32BE(0x00010000, 4);
  collection.writeUInt32BE(2, 8);
  collection.writeUInt32BE(headerSize, 12);
  collection.writeUInt32BE(headerSize, 16);
  FONT.copy(collection, headerSize);
  // TTC table offsets are relative to the collection, not the individual face.
  for (let i = 0; i < FONT.readUInt16BE(4); i++) {
    const offset = 12 + i * 16 + 8;
    collection.writeUInt32BE(headerSize + FONT.readUInt32BE(offset), headerSize + offset);
  }
  const parsed = new FontSourceBuilder(collection).build();
  expect(new DataView(parsed.font).getUint32(0)).toBe(0x00010000);
  expect(parsed.family).toBe('Noto Sans Lycian Regular');
});

test('rejects truncated and unsupported sources', () => {
  expect(() => new FontSourceBuilder(new ArrayBuffer(3)).build()).toThrow('Font source is empty or truncated.');
  expect(() => new FontSourceBuilder(new Uint8Array([1, 2, 3, 4])).build()).toThrow(
    'Unsupported or invalid font source.'
  );
});

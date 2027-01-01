import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createBasicGlyphBinary, stopCompositor } from './fixtures/native.mts';
import { packGlyphPixels } from '../src/packedGlyphPixels';

const fixture = fileURLToPath(new URL('../../../../../native/target/release/examples/glyph_fixture', import.meta.url));

function pixels(side: number) {
  return Uint8Array.from({ length: side * side * 4 }, (_, i) => (i * 31 + (i >> 5)) & 255);
}

// Measure the native process in isolation, excluding JS fixture construction.
function measure(name: string, input: Uint8Array, expected: string) {
  const args = name === 'blur' ? ['blurComposite', '1024', '1024', '5'] : [name];
  const result = spawnSync('/usr/bin/time', ['-f', '%M KiB peak RSS, %e s', fixture, ...args], {
    input,
    maxBuffer: 128 * 1024 * 1024
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.toString());
  assert.equal(createHash('sha256').update(result.stdout).digest('hex'), expected);
  console.log(name, result.stderr.toString().trim());
}

measure('blur', pixels(1024), '0fd9d5ea41fd9b4a7ef973712e6aa3eeb1e0c5d31ed61660e8091183d0b77387');
const side = 245;
const count = 49;
const raster = packGlyphPixels({ width: side, height: side, pixels: pixels(side) });
const binary = await createBasicGlyphBinary(0, raster);
stopCompositor();
const baked = Buffer.alloc(4 + count * (20 + binary.length));
baked.writeUInt16LE(count);
baked.writeUInt16LE(3, 2);
const composite = Buffer.alloc(12 + count * (12 + binary.length));
composite.write('CPK1');
composite.writeUInt32LE(count, 4);
for (let i = 0; i < count; i++) {
  const at = 4 + i * 20;
  baked.writeUInt32LE(binary.length, at + 4);
  baked.writeInt16LE((i % 5) - 2, at + 8);
  baked.writeInt16LE((i % 7) - 3, at + 10);
  baked.writeUInt16LE(side, at + 12);
  baked.writeUInt16LE(side, at + 14);
  baked.writeUInt32LE(65 + i, at + 16);
  baked.set(binary, 4 + count * 20 + i * binary.length);
  const pos = 12 + i * (12 + binary.length);
  composite.writeUInt32LE(binary.length, pos + 8);
  composite.set(binary, pos + 12);
}
measure('baked', baked, 'e6cf8ba6abaea04e2da3e9cca19fbe2d6e78dce1168dc77e96e25aaa80c5252a');
measure('composite', composite, '44a530d74003ad8990affc2a8d091957fab79211ca8500f8534b5efaeca7e2e9');

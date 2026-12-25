import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  compressTexture,
  initializeCompressor,
  premultiplyRgba
} from '../../../texture-compressor/adapter/src/kernel';

const wasm = new URL('../../../texture-compressor/core/dist/texture-compressor.wasm', import.meta.url);
initializeCompressor(new Uint8Array(await readFile(wasm)));

test('WASM premultiplies only the selected RGBA bytes and preserves the source', () => {
  const source = Uint8Array.of(1, 224, 112, 48, 0, 255, 128, 1, 128, 2);
  const original = source.slice();
  const converted = premultiplyRgba(source.subarray(1, 9));
  assert.deepEqual(converted, Uint8Array.of(0, 0, 0, 0, 128, 64, 1, 128));
  assert.deepEqual(source, original);
  assert.throws(() => premultiplyRgba(source), /complete RGBA/);
});

for (const format of ['dxt5', 'etc2'] as const) {
  test(format + ' preserves the selected input representation without modifying PNG pixels', async () => {
    // Four constant 4x4 blocks model hidden border RGB, faint coverage,
    // a translucent image and an opaque interior.
    const pixels = new Uint8Array(8 * 8 * 4);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const a = [0, 32, 128, 255][(y >> 2) * 2 + (x >> 2)];
        pixels.set([224, 112, 48, a], (y * 8 + x) * 4);
      }
    const original = pixels.slice();
    const source = { width: 8, height: 8, pixels, debug: true };
    const legacy = await compressTexture(format, source);
    const straight = await compressTexture(format, { ...source, alphaMode: 'straight' });
    assert.deepEqual(legacy.data, straight.data);
    await assert.rejects(compressTexture(format, { ...source, alphaMode: 'premultiplied' }), /premultiplied RGBA/);
    const converted = premultiplyRgba(pixels);
    const encoded = await compressTexture(format, { ...source, pixels: converted, alphaMode: 'premultiplied' });
    assert.deepEqual(pixels, original);
    assert.equal(encoded.data.length, 64);
    assert.ok(encoded.debugRgba);
    for (const [i, expected] of converted.entries()) {
      const actual = encoded.debugRgba[i];
      assert.ok(Math.abs(actual - expected) <= (i % 4 === 3 ? 1 : 6), `channel ${i}: ${actual} vs ${expected}`);
    }
  });
}

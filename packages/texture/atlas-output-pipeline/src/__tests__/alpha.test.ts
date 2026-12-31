import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { apply_color_margin, initSync as initializeMargins } from '../../../texture-atlas-clusterizer/adapter/src/wasm_glue';
import {
  compressTexture,
  initializeCompressor,
  premultiplyRgba
} from '../../../texture-compressor/adapter/src/kernel';

const wasm = new URL('../../../../../wasm/texture-compressor-algo.wasm', import.meta.url);
initializeCompressor(new Uint8Array(await readFile(wasm)));

test('WASM premultiplies only the selected RGBA bytes and preserves the source', () => {
  const source = Uint8Array.of(1, 224, 112, 48, 0, 255, 128, 1, 128, 2);
  const original = source.slice();
  const converted = premultiplyRgba(source.subarray(1, 9));
  assert.deepEqual(converted, Uint8Array.of(0, 0, 0, 0, 128, 64, 1, 128));
  assert.deepEqual(source, original);
  assert.throws(() => premultiplyRgba(source), /complete RGBA/);
});

test('margin uploads validate geometry and preserve large row offsets', async () => {
  const margins = new URL('../../../../../wasm/texture-atlas-clusterizer-algo.wasm', import.meta.url);
  initializeMargins(new Uint8Array(await readFile(margins)));
  const pixels = new Uint8Array(4096 * 5 * 4);
  pixels.set([1, 2, 3, 255]);
  const output = apply_color_margin(pixels, 4096, 5, 2, true);
  assert.deepEqual([...output.slice(-4)], [1, 2, 3, 255]);
  assert.throws(() => apply_color_margin(pixels, 4096, 6, 2, true), RangeError);
  assert.throws(() => apply_color_margin(pixels, 4096, 5, 65536, true), RangeError);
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

test('SIMD sprite premultiplication matches scalar WASM for every channel and alpha plus a tail', async () => {
  const png = new URL('../../../../../wasm/bitmap-font-compositor.wasm', import.meta.url);
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(await readFile(png))));
  const { memory, alloc, dealloc, premultiply_atlas_rgba: convert } = exports as unknown as {
    memory: WebAssembly.Memory;
    alloc(size: number): number;
    dealloc(pointer: number, size: number): void;
    premultiply_atlas_rgba(pointer: number, size: number): number;
  };
  const source = new Uint8Array((65536 + 3) * 4);
  for (let i = 0; i < source.length / 4; i++) {
    const value = i & 255;
    source.set([value, 255 - value, value ^ 85, (i >> 8) & 255], i * 4);
  }
  const pointer = alloc(source.length + 4);
  try {
    // The packed page header offsets the first vector by four bytes.
    new Uint8Array(memory.buffer, pointer + 4, source.length).set(source);
    assert.equal(convert(pointer + 4, source.length), 0);
    assert.deepEqual(new Uint8Array(memory.buffer, pointer + 4, source.length), premultiplyRgba(source));
  } finally {
    dealloc(pointer, source.length + 4);
  }
});

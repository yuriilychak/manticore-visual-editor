import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  apply_color_margin,
  initSync as initializeMargins
} from '../../../texture-atlas-clusterizer/adapter/src/wasm_glue';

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

test('SIMD sprite premultiplication matches scalar arithmetic for every channel and alpha plus a tail', async () => {
  const png = new URL('../../../../../wasm/bitmap-font-compositor.wasm', import.meta.url);
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(await readFile(png))));
  const {
    memory,
    alloc,
    dealloc,
    premultiply_atlas_rgba: convert
  } = exports as unknown as {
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
    assert.deepEqual(
      new Uint8Array(memory.buffer, pointer + 4, source.length),
      source.map((value, i) => (i % 4 === 3 ? value : Math.round((value * source[i - (i % 4) + 3]) / 255)))
    );
  } finally {
    dealloc(pointer, source.length + 4);
  }
});

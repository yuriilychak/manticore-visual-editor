import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import { createBasicGlyphBinary, initializeCompositor } from '../src/compositorWasm.ts';
import { packGlyphPixels } from '../src/packedGlyphPixels.ts';

const path =
  process.argv[2] ??
  new URL('../core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm', import.meta.url);
const module = await WebAssembly.compile(await readFile(path));
await initializeCompositor(module);

function pixels(side: number) {
  return Uint8Array.from({ length: side * side * 4 }, (_, i) => (i * 31 + (i >> 5)) & 255);
}

// Isolate each operation from earlier heap growth and from fixture preparation.
async function measure(name: 'blur' | 'baked' | 'composite', request: Uint8Array, expected: string) {
  const { exports: wasm } = await WebAssembly.instantiate(module, {});
  const { memory, alloc, dealloc } = wasm as {
    memory: WebAssembly.Memory;
    alloc: (size: number) => number;
    dealloc: (ptr: number, size: number) => void;
  };
  const input = alloc(request.length);
  new Uint8Array(memory.buffer, input, request.length).set(request);
  const result = alloc(12);
  const samples = [];
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    let output: number;
    let length: number;
    if (name === 'blur') {
      length = (1024 + 30) ** 2 * 4;
      output = alloc(length);
      assert.equal(
        (wasm.blur_composite_mask_packed as (...args: number[]) => number)(
          input,
          request.length,
          1024,
          1024,
          5,
          output,
          length
        ),
        0
      );
    } else {
      const pack = name === 'baked' ? wasm.pack_baked_glyph_levels_packed : wasm.pack_composite_page_packed;
      assert.equal((pack as (...args: number[]) => number)(input, request.length, result, 12), 0);
      const view = new DataView(memory.buffer);
      output = view.getUint32(result, true);
      length = view.getUint32(result + 4, true);
    }
    if (i >= 2) samples.push(performance.now() - start);
    if (i === 6) {
      const digest = createHash('sha256')
        .update(new Uint8Array(memory.buffer, output, length))
        .digest('hex');
      console.log(
        name,
        (memory.buffer.byteLength / 2 ** 20).toFixed(2),
        'MiB',
        samples.sort((a, b) => a - b)[2].toFixed(2),
        'ms',
        digest
      );
      assert.equal(digest, expected);
    }
    dealloc(output, length);
  }
  dealloc(result, 12);
  dealloc(input, request.length);
}

await measure('blur', pixels(1024), '0fd9d5ea41fd9b4a7ef973712e6aa3eeb1e0c5d31ed61660e8091183d0b77387');
const side = 245;
const count = 49;
const raster = packGlyphPixels({ width: side, height: side, pixels: pixels(side) });
const binary = await createBasicGlyphBinary(0, raster);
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
await measure('baked', baked, 'e6cf8ba6abaea04e2da3e9cca19fbe2d6e78dce1168dc77e96e25aaa80c5252a');
await measure('composite', composite, '44a530d74003ad8990affc2a8d091957fab79211ca8500f8534b5efaeca7e2e9');

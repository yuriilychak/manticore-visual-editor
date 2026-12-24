import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import { blurCompositeMaskPixels, initializeCompositor } from '../src/compositorWasm.ts';
import { packGlyphPixels } from '../src/packedGlyphPixels.ts';

// Use a fresh process per build. Reference digests come from release 75b67c2.
const path =
  process.argv[2] ??
  new URL('../core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm', import.meta.url);
await initializeCompositor(await WebAssembly.compile(await readFile(path)));
function raster(width: number, height: number) {
  const pixels = Uint8Array.from({ length: width * height * 4 }, (_, i) => (i * 31 + (i >> 5)) & 255);
  return packGlyphPixels({ pixels, width, height });
}

async function measure(name: string, run: () => Promise<Uint8Array>, expected: string) {
  const samples = [];
  for (let i = 0; i < 15; i++) {
    const start = performance.now();
    await run();
    if (i >= 4) samples.push(performance.now() - start);
  }
  const digest = createHash('sha256')
    .update(await run())
    .digest('hex');
  console.log(name, samples.sort((a, b) => a - b)[5].toFixed(3), 'ms median', digest);
  assert.equal(digest, expected);
}

const source = raster(257, 191);
await measure(
  'shadow',
  () => blurCompositeMaskPixels(source, 4.5),
  '28edda87c085ccdc9ef8874326aae2162df79514c4f48873090379e4e029552c'
);

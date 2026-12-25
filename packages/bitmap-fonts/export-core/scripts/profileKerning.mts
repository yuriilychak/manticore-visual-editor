import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import { FontkitFontAdapter } from '@snowb/font-core';

import { combineRuntimeKerning, extractSourceKerning, initializeCompositor } from '../src/compositorWasm';
import { sourceKerningRows } from '../src/runtimeMetrics';

// Supply a local font and an optional JSON map of variation coordinates.
const data = Uint8Array.from(await readFile(process.argv[2])).buffer;
const variationSettings: Record<string, number> = JSON.parse(process.argv[3] ?? '{}');
const wasm = new URL('../core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm', import.meta.url);
await initializeCompositor(await WebAssembly.compile(await readFile(wasm)));
const font = FontkitFontAdapter.create(data);
const letters = [];
for (let cp = 33; cp < 0x3000 && letters.length < 128; cp++) {
  const ch = String.fromCodePoint(cp);
  if (font.charToGlyphIndex(ch)) letters.push(ch);
}
assert.ok(letters.length, 'No supported characters in the benchmark range');
const text = letters.join('');
const size = 36;
const start = performance.now();
const reference = sourceKerningRows({ text, font, size, variationSettings });
const mid = performance.now();
const actual = await extractSourceKerning(data, text, 0, letters.length, variationSettings);
const end = performance.now();
if (!actual) {
  console.log('Compatibility fallback to fontkit');
} else {
  // Compare the exact persisted precision. Fontkit can emit near-zero float noise.
  const rows = actual.map((pair) => ({ ...pair, size }));
  assert.deepEqual(await combineRuntimeKerning([], rows), await combineRuntimeKerning([], reference));
  const split = Math.floor(letters.length / 2);
  const left = await extractSourceKerning(data, text, 0, split, variationSettings);
  const right = await extractSourceKerning(data, text, split, letters.length, variationSettings);
  assert.ok(left && right);
  assert.deepEqual([...left, ...right], actual);
  console.log(
    letters.length,
    'letters',
    actual.length,
    'pairs',
    (mid - start).toFixed(1),
    'ms fontkit',
    (end - mid).toFixed(1),
    'ms WASM'
  );
}

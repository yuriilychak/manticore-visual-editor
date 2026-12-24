import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import { createPreviewRenderer, initializeCompositor } from '../src/compositorWasm.ts';

// Run each build in a fresh process so the bridge retains only that WASM instance.
const path =
  process.argv[2] ??
  new URL('../core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm', import.meta.url);
await initializeCompositor(await WebAssembly.compile(await readFile(path)));
const directory = new Uint8Array(76);
directory.set([
  77, 65, 84, 76, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 64, 0, 64, 0, 0, 64, 0, 0, 65, 0, 0, 0, 0, 0, 1, 0,
  64, 0, 64
]);
directory[52] = 5;
directory.set([64, 0, 64, 0], 64);
const pixels = Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) => (i * 31 + (i >> 5)) & 255);
const renderer = await createPreviewRenderer(directory, [pixels]);
try {
  for (const scale of [1, 1.25]) {
    const side = 64 * scale;
    const list = Array.from({ length: 96 }, (_, i) => ({
      letter: 'A',
      next: '',
      x: (i % 12) * side,
      y: Math.floor(i / 12) * side,
      width: side,
      height: side
    }));
    const request = {
      level: 0,
      scale,
      drawYOffset: 0,
      layout: { width: side * 12, height: side * 8, xOffset: 0, yOffset: 0, list }
    };
    const samples = [];
    for (let i = 0; i < 15; i++) {
      const start = performance.now();
      renderer.render(request);
      if (i >= 4) samples.push(performance.now() - start);
    }
    console.log(
      scale,
      samples.sort((a, b) => a - b)[5].toFixed(2),
      'ms median',
      createHash('sha256').update(renderer.render(request).pixels).digest('hex')
    );
  }
} finally {
  renderer.dispose();
}

// Exercise partial vectors, edge coverage, transparent texels and ordered blending.
const digest = createHash('sha256');
for (const tinted of [false, true]) {
  if (tinted) {
    directory[6] = 1;
    directory.set([1, 0, 1, 0, 137, 31, 97, 223], 52);
  }
  const clipped = await createPreviewRenderer(directory, [pixels]);
  try {
    for (const scale of [1, 0.0625, 0.71, 1.125, 2.37]) {
      const list = [-5, 4, 7.25].map((x) => ({ letter: 'A', next: '', x, y: x, width: 64, height: 64 }));
      digest.update(
        clipped.render({
          level: 0,
          scale,
          drawYOffset: 0,
          layout: { width: 61, height: 53, xOffset: 0, yOffset: 0, list }
        }).pixels
      );
    }
  } finally {
    clipped.dispose();
  }
}
assert.equal(digest.digest('hex'), '42dc8f93a904a1c4d288126d4ddd181a16eb4dfbc1f6d95935fcab017b7d308b');

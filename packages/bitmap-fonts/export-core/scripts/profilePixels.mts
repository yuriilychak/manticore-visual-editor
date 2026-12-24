import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import {
  blurCompositeMaskPixels,
  createBasicGlyphBinary,
  packBakedGlyphLevels,
  gradientGlyphPixels,
  initializeCompositor,
  scaleImageRaster
} from '../src/compositorWasm.ts';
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
await measure(
  'up',
  () => scaleImageRaster(source, 1.25),
  '79c82f167abdfa131d5708e504530a93eb245c4d077664a0074b64bb73cc23eb'
);
await measure(
  'down',
  () => scaleImageRaster(source, 0.43),
  '8a6e3010fe75710824430453990c4d167e0a00e247d0a89d07b9013ea059f6be'
);
const stops = [0, 0.27, 0.55, 0.55, 1];
await measure(
  'linear',
  () => gradientGlyphPixels(source, 0, 37, stops, 0),
  '332fd7d64c08dc3594ba6d36f8b4212182384bafdc5ed48f28c21abd1a706b93'
);
await measure(
  'mask',
  () => gradientGlyphPixels(source, 1, 0, stops, 2),
  'f94325006a28b6bd5398c025ab0a2230b728dfac50b4f2a3d570f1e8710e9ee2'
);
await measure(
  'edge',
  () => gradientGlyphPixels(source, 0, 0, stops, 3),
  '800971b5123bcf83d74977a76690f563304c75bf9fd0ad2e5265654e3d0f437d'
);
await measure(
  'rising',
  () => gradientGlyphPixels(source, 0, -65, stops, 4),
  'a2c048ed3d98058602b92b1787134150e73955e228a25d8f2b9a9fc3fdd210d6'
);

async function atlas(width: number, height: number, count: number) {
  const basic = raster(width, height);
  const entries = await Promise.all(
    Array.from({ length: count }, async (_, i) => ({
      binary: await createBasicGlyphBinary(65 + i, basic),
      level: 0,
      crop: { x: (i % 5) - 2, y: (i % 7) - 3, width, height }
    }))
  );
  return async () => {
    const page = await packBakedGlyphLevels(entries);
    assert.ok(page);
    return Buffer.concat([page.placementData, page.atlas]);
  };
}
await measure('atlas', await atlas(93, 91, 81), '0db3e5ed2591a9b82bed1c3194f88e8c2f814dd82585941bab486425997f2f4e');
await measure('narrow', await atlas(8, 125, 96), '8f07a188d0ed7a010cd60d849a329f813184677a9e3d30650f9f0460258e9664');

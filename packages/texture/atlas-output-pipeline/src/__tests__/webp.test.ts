import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import { PNG } from 'pngjs';

import { AtlasOutputPipeline } from '../node';

const WORKER = fileURLToPath(new URL('../../dist/worker.mjs', import.meta.url));
const DECODER = createDecoder({
  wasmBinary: await readFile(new URL(import.meta.resolve('@jsquash/webp/codec/dec/webp_dec.wasm')))
});

for (const output of ['font', 'sprite', 'font-webp', 'sprite-webp'] as const) {
  test(output + ' encodes the runtime alpha contract and keeps preview RGB straight', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'webp-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const pipeline = new AtlasOutputPipeline(WORKER, { projectPath: dir, resolveDirectory: () => dir, output });
    const pixels = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 4096; i++) pixels.set(i % 2 ? [213, 120, 0, i % 256] : [0, 0, 255, i % 256], i * 4);
    const steps: string[] = [];
    await pipeline.exportAtlasImages(
      [{ assetId: 1, name: 'page', width: 64, height: 64, pixels: pixels.slice(), marginsApplied: true }],
      dir,
      (e) => steps.push(e.step)
    );
    if (output === 'sprite' || output === 'font') {
      assert.deepEqual(steps, ['png', 'webp', 'complete']);
      const preview = PNG.sync.read(await readFile(join(dir, 'page.preview.png')));
      assert.deepEqual(new Uint8Array(preview.data), pixels);
    } else assert.deepEqual(steps, ['webp', 'complete']);
    for (let i = 0; i < pixels.length; i += 4) {
      for (let c = i; c < i + 3; c++) pixels[c] = Math.round((pixels[c] * pixels[i + 3]) / 255);
    }
    const result = await readFile(join(dir, 'page.webp'));
    assert.equal(result.toString('ascii', 12, 16), 'VP8L');
    assert.deepEqual(new Uint8Array((await DECODER).decode(result)!.data), pixels);
  });
}

test('uses a smaller lossy encoding for soft greyscale textures and retains coverage', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'webp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pipeline = new AtlasOutputPipeline(WORKER, {
    projectPath: dir,
    resolveDirectory: () => dir,
    output: 'sprite-webp'
  });
  const pixels = new Uint8Array(128 * 128 * 4);
  let seed = 17;
  for (let i = 0; i < 128 * 128; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 80 + (i % 128) + (seed >>> 28);
    pixels.set([value, value, value, 160 + (i % 96)], i * 4);
  }
  await pipeline.exportAtlasImages(
    [{ assetId: 1, name: 'atlas', width: 128, height: 128, pixels: pixels.slice(), marginsApplied: true }],
    dir
  );
  const result = await readFile(join(dir, 'atlas.webp'));
  assert.ok(result.includes(Buffer.from('VP8 ')));
  const decoded = (await DECODER).decode(result)!;
  for (let i = 3; i < pixels.length; i += 4) {
    assert.equal(decoded.data[i], pixels[i]);
    for (let c = i - 3; c < i; c++) assert.ok(decoded.data[c] <= pixels[i]);
  }
});

test('rejects smaller lossy candidates when chroma subsampling destroys fine detail', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'webp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pipeline = new AtlasOutputPipeline(WORKER, {
    projectPath: dir,
    resolveDirectory: () => dir,
    output: 'font-webp'
  });
  const pixels = new Uint8Array(128 * 128 * 4);
  let seed = 42;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels.set([seed >>> 24, (seed >>> 16) & 255, (seed >>> 8) & 255, 255], i);
  }
  await pipeline.exportAtlasImages(
    [{ assetId: 1, name: 'font-1', width: 128, height: 128, pixels: pixels.slice(), marginsApplied: true }],
    dir
  );
  const result = await readFile(join(dir, 'font-1.webp'));
  assert.equal(result.toString('ascii', 12, 16), 'VP8L');
  assert.deepEqual(new Uint8Array((await DECODER).decode(result)!.data), pixels);
});

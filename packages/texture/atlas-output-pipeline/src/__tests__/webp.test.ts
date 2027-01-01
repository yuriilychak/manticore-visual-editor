import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import { PNG } from 'pngjs';

import { NativeTools } from '../../../../project/src/native-tools';

const EXECUTABLE = fileURLToPath(new URL('../../../../../native/target/release/manticore-tools', import.meta.url));
async function encode(dir: string, name: string, pixels: Uint8Array, width: number, font: boolean) {
  const tools = new NativeTools(EXECUTABLE);
  const steps: string[] = [];
  try {
    const page = { assetId: 1, name, width, height: width, pixels };
    await tools.encodePages(
      dir,
      [font ? { ...page, marginsApplied: true } : { ...page, marginsApplied: false, sprites: [] }],
      ({ step }) => steps.push(step)
    );
    return steps;
  } finally {
    tools.stop();
  }
}
const DECODER = createDecoder({
  wasmBinary: await readFile(new URL(import.meta.resolve('@jsquash/webp/codec/dec/webp_dec.wasm')))
});

for (const output of ['font', 'sprite'] as const) {
  test(output + ' encodes the runtime alpha contract and keeps preview RGB straight', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'webp-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const pixels = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 4096; i++) pixels.set(i % 2 ? [213, 120, 0, i % 256] : [0, 0, 255, i % 256], i * 4);
    const steps = await encode(dir, 'page', pixels, 64, output === 'font');
    assert.deepEqual(steps, [...(output === 'sprite' ? ['colorMargins'] : []), 'png', 'webp', 'complete']);
    const preview = PNG.sync.read(await readFile(join(dir, 'page.preview.png')));
    assert.deepEqual(new Uint8Array(preview.data), pixels);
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
  const pixels = new Uint8Array(128 * 128 * 4);
  let seed = 17;
  for (let i = 0; i < 128 * 128; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 80 + (i % 128) + (seed >>> 28);
    pixels.set([value, value, value, 160 + (i % 96)], i * 4);
  }
  await encode(dir, 'atlas', pixels, 128, false);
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
  const pixels = new Uint8Array(128 * 128 * 4);
  let seed = 42;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels.set([seed >>> 24, (seed >>> 16) & 255, (seed >>> 8) & 255, 255], i);
  }
  await encode(dir, 'font-1', pixels, 128, true);
  const result = await readFile(join(dir, 'font-1.webp'));
  assert.equal(result.toString('ascii', 12, 16), 'VP8L');
  assert.deepEqual(new Uint8Array((await DECODER).decode(result)!.data), pixels);
});

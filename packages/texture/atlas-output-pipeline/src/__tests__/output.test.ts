import assert from 'node:assert/strict';
import test from 'node:test';

import { validateAtlasJobs, prepareAtlasPage, validateAtlasPage } from '../index';

const sprite = { x: 2, y: 2, width: 4, height: 4, scaleFix: false };
function page() {
  const pixels = new Uint8Array(260).subarray(4);
  pixels.set([9, 1, 255, 0, 111, 57, 128, 1]);
  return { width: 8, height: 8, pixels, marginsApplied: true as const };
}

test('rejects bad dimensions, stride, margin flags and clipped padding before processing', () => {
  for (const invalid of [{ width: 0 }, { width: 1.2 }, { height: 7 }, { pixels: new Uint8Array(255) }])
    assert.throws(() => validateAtlasPage({ ...page(), ...invalid }));
  for (const invalid of [{ x: 1 }, { y: 1 }, { width: 5 }, { height: 5 }, { height: 0 }, { x: 2.5 }])
    assert.throws(() => validateAtlasPage({ ...page(), marginsApplied: false, sprites: [{ ...sprite, ...invalid }] }));
  assert.throws(() => validateAtlasPage({ ...page(), sprites: [] } as never));
});

test('processes only unfinished pages with sprites, preserving view offsets', async () => {
  const input = page();
  let calls = 0;
  const processor = {
    async applyColorMargins(data: Uint8ClampedArray) {
      calls++;
      data[0] = 20;
    }
  };
  await prepareAtlasPage(input, processor);
  await prepareAtlasPage({ ...input, marginsApplied: false, sprites: [] }, processor);
  await prepareAtlasPage({ ...input, marginsApplied: false, sprites: [sprite] }, processor);
  assert.equal(calls, 1);
  assert.equal(input.pixels[0], 20);
  assert.equal(new Uint8Array(input.pixels.buffer)[0], 0);
});

const fontPage = (name = 'font') => ({
  assetId: 42,
  name,
  width: 8,
  height: 8,
  pixels: new Uint8Array(256),
  marginsApplied: true as const
});

test('invalid destinations and duplicate pages fail before transfer', async () => {
  const job = fontPage();
  for (const change of [
    { assetId: -1 },
    { assetId: 65536 },
    { name: '..' },
    { name: 'a/b' },
    { subfolder: '../outside' },
    { subfolder: '/root' },
    { subfolder: 'C:\\tmp' }
  ])
    assert.throws(() => validateAtlasJobs([{ ...job, ...change }]));
  assert.throws(() => validateAtlasJobs([job, fontPage('FONT')]), /Duplicate/);
});

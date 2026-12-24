import assert from 'node:assert/strict';
import test from 'node:test';

import { type AtlasPage, encodeAtlasPage, prepareAtlasPage, validateAtlasPage } from '../index.ts';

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

test('one straight RGBA source feeds all variants and optional debug PNGs', async () => {
  const input = page();
  const steps: string[] = [];
  const result = await encodeAtlasPage(
    input,
    {
      async encodePng({ pixels }) {
        return pixels.slice(0, 8);
      },
      async compress(format, source) {
        assert.equal(source.debug, true);
        assert.deepEqual(source.pixels, page().pixels);
        return {
          ...source,
          data: new Uint8Array([1]),
          debugRgba: source.pixels.map(() => (format === 'dxt5' ? 2 : 3))
        };
      }
    },
    true,
    (step) => steps.push(step)
  );
  assert.deepEqual(steps, ['png', 'dxt5', 'etc2']);
  assert.deepEqual(result.png, input.pixels.slice(0, 8));
  assert.equal(result.dxt5.previewPng?.[0], 2);
  assert.equal(result.etc2.previewPng?.[0], 3);
});

test('a failed variant stops the page before further work', async () => {
  const steps: string[] = [];
  await assert.rejects(
    encodeAtlasPage(
      page(),
      {
        async encodePng(input: AtlasPage) {
          return input.pixels;
        },
        async compress(format, source) {
          steps.push(format);
          return { ...source, width: 16, data: source.pixels };
        }
      },
      false,
      (step) => steps.push(step)
    ),
    /dimensions/
  );
  assert.deepEqual(steps, ['png', 'dxt5']);
});

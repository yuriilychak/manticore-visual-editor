import { projectCodec } from '@snowb/project-core';
import assert from 'node:assert/strict';
import test from 'node:test';

import { BitmapFontEngine } from '../index';

test('independent sessions can open v3 projects without a Worker or document', async () => {
  const first = new BitmapFontEngine();
  const second = new BitmapFontEngine();
  const bytes = projectCodec
    .encode({ name: 'example', glyphImages: [{ buffer: Uint8Array.of(1, 2, 3) }] })
    .slice().buffer;
  assert.throws(() => first.project.open(bytes), /not initialized/);
  first.initialize();
  first.initialize();
  second.initialize();
  const project = await first.project.open(bytes);
  (project.glyphImages![0].buffer as Uint8Array).fill(0);
  first.dispose();
  first.dispose();
  assert.throws(() => first.project.open(bytes), { name: 'AbortError' });
  assert.throws(() => first.initialize(), { name: 'AbortError' });
  assert.deepEqual((await second.project.open(bytes)).glyphImages![0].buffer, Uint8Array.of(1, 2, 3));
  await assert.rejects(second.generate({} as never, undefined, { signal: AbortSignal.abort() }), {
    name: 'AbortError'
  });
  await assert.rejects(second.exportRuntime({} as never, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  second.dispose();
});

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

import { type AtlasOutputProgress, validateAtlasJobs } from '../index';
import { AtlasOutputPipeline } from '../node';

const worker = fileURLToPath(new URL('../../dist/worker.mjs', import.meta.url));
const page = (name = 'font') => ({
  assetId: 42,
  name,
  width: 8,
  height: 8,
  pixels: new Uint8Array(256),
  marginsApplied: true as const
});

test('invalid destinations and duplicate pages fail before transfer', async () => {
  const job = page();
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
  const pipeline = new AtlasOutputPipeline(worker, { projectPath: '/test', resolveDirectory: () => assert.fail() });
  await assert.rejects(pipeline.exportAtlasImages([job], '/other'), /not open/);
  await assert.rejects(pipeline.exportAtlasImages([job, page('FONT')], '/test'), /Duplicate/);
  assert.equal(job.pixels.length, 256);
});

test('real workers transfer pages, encode straight alpha, write previews and report completion', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pipeline = new AtlasOutputPipeline(worker, { projectPath: dir, resolveDirectory: () => dir });
  const job = page();
  job.pixels.set([9, 18, 36, 0, 111, 57, 128, 78]);
  const sprite = {
    ...page('atlas'),
    marginsApplied: false as const,
    includeCompressedPreviews: true,
    sprites: [{ x: 2, y: 2, width: 4, height: 4, scaleFix: true }]
  };
  sprite.pixels.set([210, 42, 60, 128], (2 * 8 + 2) * 4);
  const events: AtlasOutputProgress[] = [];
  await pipeline.exportAtlasImages([job, sprite], dir, (event) => events.push(event));
  assert.equal(job.pixels.byteLength, 0);
  assert.equal(events.at(-1)?.completed, 2);
  for (const name of ['font', 'atlas']) {
    assert.deepEqual(
      events.filter((e) => e.name === name).map((e) => e.step),
      [...(name === 'atlas' ? ['colorMargins'] : []), 'png', 'dxt5', 'etc2', 'complete']
    );
    for (const ext of ['etc2', 'dxt5']) {
      assert.equal((await readFile(join(dir, name + '.' + ext))).length, 64);
      if (name === 'atlas') assert.equal((await readFile(join(dir, name + '.' + ext + '.png'))).readUInt32BE(16), 8);
    }
    const png = await readFile(join(dir, name + '.png'));
    assert.equal(png.readUInt32BE(16), 8);
    const at = png.indexOf('IDAT');
    const raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
    // All PNG filters leave the first pixel unchanged. An isolated alpha
    // sample surrounded by zero alpha also has a zero predictor.
    if (name === 'font') assert.deepEqual([...raw.subarray(1, 5)], [9, 18, 36, 0]);
    else {
      assert.deepEqual([...raw.subarray(1, 5)], [210, 42, 60, 0]);
      assert.equal(raw[2 * 33 + 12], 128);
    }
  }
  await assert.rejects(pipeline.exportAtlasImages([page()], dir), /42\/font complete.*EEXIST/);
});

test('sprite output premultiplies exactly once and leaves the editor preview straight', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-pma-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pipeline = new AtlasOutputPipeline(worker, { projectPath: dir, resolveDirectory: () => dir, output: 'sprite-png' });
  const job = { ...page('atlas'), marginsApplied: false as const, sprites: [] };
  job.pixels.set([213, 120, 255, 128]);
  const steps: string[] = [];
  await pipeline.exportAtlasImages([job], dir, ({ step }) => steps.push(step));
  assert.deepEqual(steps, ['png', 'complete']);
  const padded = {
    ...page('padded'),
    marginsApplied: false as const,
    sprites: [{ x: 2, y: 2, width: 4, height: 4, scaleFix: true }]
  };
  padded.pixels.set([213, 120, 255, 128], (2 * 8 + 2) * 4);
  const progress: string[] = [];
  await pipeline.exportAtlasImages([padded], dir, ({ step }) => progress.push(step));
  assert.deepEqual(progress, ['colorMargins', 'png', 'complete']);
  const firstPixel = async (name: string) => {
    const png = await readFile(join(dir, name));
    const start = png.indexOf('IDAT');
    // No PNG filter changes the first pixel of the first row.
    const row = inflateSync(png.subarray(start + 4, start + 4 + png.readUInt32BE(start - 4)));
    return [...row.subarray(1, 5)];
  };
  assert.deepEqual(await firstPixel('atlas.preview.png'), [213, 120, 255, 128]);
  assert.deepEqual(await firstPixel('atlas.png'), [107, 60, 128, 128]);
  assert.deepEqual(await firstPixel('padded.preview.png'), [213, 120, 255, 0]);
  assert.deepEqual(await firstPixel('padded.png'), [0, 0, 0, 0]);
});

test('abort stops an active fallback encoder and allows another export', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atlas-abort-'));
  try {
    const pipeline = new AtlasOutputPipeline(worker, { projectPath: root, resolveDirectory: () => root });
    const controller = new AbortController();
    const pending = pipeline.exportAtlasImages([page()], root, undefined, controller.signal);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await pipeline.exportAtlasImages([page()], root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

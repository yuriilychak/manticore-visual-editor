/** @jest-environment node */
import { afterEach, expect, test } from '@jest/globals';
import { resolve } from 'node:path';

import { packQuadAtlasImages } from '../../../../packages/texture/atlas-packer/src/quad-atlas-packing';

import { NativeTools } from '../native-tools';

const EXECUTABLE = resolve(__dirname, '../../../../native/target/release/manticore-tools');
const TOOLS = new NativeTools(EXECUTABLE);

afterEach(() => TOOLS.stop());

test('native quad layouts match WASM across concurrent requests', async () => {
  const cases = [
    [],
    [{ id: 42, width: 1, height: 1 }],
    [
      { id: 2, width: 28, height: 12 },
      { id: 9, width: 12, height: 28 }
    ],
    [{ id: 3, width: 4092, height: 4092 }],
    [{ id: 4, width: 4093, height: 1 }],
    Array.from({ length: 300 }, (_, id) => ({ id, width: 12 + ((id * 37) % 76), height: 12 + ((id * 53) % 76) }))
  ];
  const layouts = await Promise.all(cases.map((images) => TOOLS.packQuad(images)));
  expect(layouts).toEqual(await Promise.all(cases.map(packQuadAtlasImages)));
  expect(layouts[2]?.items[1].rotated).toBe(true);
});

test('native polygon generations report progress and restore source indices', async () => {
  const steps: number[] = [];
  const result = await TOOLS.packPolygons(
    64,
    [
      [2, 2, 10, 2, 2, 10],
      [12, 2, 26, 2, 26, 16, 12, 16]
    ],
    (n) => steps.push(n)
  );
  expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(result).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 0 }), expect.objectContaining({ id: 1 })])
  );
  await expect(TOOLS.packPolygons(64, [[1, 2, 3]], () => {})).rejects.toThrow('Invalid polygon');
});

test('rejects invalid dimensions and handles a missing executable', async () => {
  await expect(TOOLS.packQuad([{ id: 1, width: -1, height: 5 }])).rejects.toThrow('Invalid atlas rectangle');
  await expect(new NativeTools(EXECUTABLE + '-missing').packQuad([])).rejects.toThrow('ENOENT');
});

test('shutdown rejects pending jobs and a new session can start', async () => {
  const job = TOOLS.packQuad([]);
  TOOLS.stop();
  await expect(job).rejects.toThrow('stopped');
  await expect(TOOLS.packQuad([])).resolves.toBeNull();
});

test('cancelling active and queued work preserves unrelated requests', async () => {
  const active = new AbortController();
  const waiting = new AbortController();
  const first = TOOLS.packQuad([], active.signal);
  const second = TOOLS.packQuad([], waiting.signal);
  const last = TOOLS.packQuad([{ id: 7, width: 12, height: 28 }]);
  const rejected = Promise.all([first, second].map((job) => expect(job).rejects.toThrow('cancelled')));
  waiting.abort();
  active.abort();
  await rejected;
  await expect(last).resolves.toMatchObject({ width: 32, height: 32 });
});

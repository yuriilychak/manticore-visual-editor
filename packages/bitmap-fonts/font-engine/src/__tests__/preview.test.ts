import assert from 'node:assert/strict';
import test from 'node:test';

import type { FontWorkerPool } from '../FontWorkerPool';
import { FontPreview } from '../preview';
import { previewGeometry } from '../utils';

test('a superseded frame shares a pending upload, and a replacement source cancels it', async () => {
  let uploads = 0;
  const pool = {
    run: (_kind: string, _input: unknown, signal: AbortSignal) =>
      new Promise<void>((_, reject) => {
        uploads++;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })
  };
  const preview = new FontPreview(pool as unknown as FontWorkerPool);
  const source = { sizes: [12], levels: [], selectIndex: () => 0, atlasPixels: [], previewDirectory: new Uint8Array() };
  const geometry = previewGeometry(source, 12, 1, { size: 12, lineHeight: 16 });
  const render = (font: typeof source) =>
    assert.rejects(preview.render(font, geometry, 'A', 12), { name: 'AbortError' });
  const first = render(source);
  const second = render(source);
  assert.equal(uploads, 1);
  const third = render({ ...source });
  assert.equal(uploads, 2);
  preview.dispose();
  await Promise.all([first, second, third]);
});

test('a failed preview upload can be retried with the same source', async () => {
  let uploads = 0;
  const pool = {
    async run() {
      uploads++;
      throw new Error('Upload failed');
    }
  };
  const preview = new FontPreview(pool as unknown as FontWorkerPool);
  const source = { sizes: [12], levels: [], selectIndex: () => 0, atlasPixels: [], previewDirectory: new Uint8Array() };
  const geometry = previewGeometry(source, 12, 1, { size: 12, lineHeight: 16 });
  await assert.rejects(preview.render(source, geometry, 'A', 12), /Upload failed/);
  await assert.rejects(preview.render(source, geometry, 'A', 12), /Upload failed/);
  assert.equal(uploads, 2);
  preview.dispose();
});

test('native preview skips superseded frames and keeps the uploaded snapshot', async () => {
  const calls: string[] = [];
  let release!: () => void;
  const upload = new Promise<void>((resolve) => {
    release = resolve;
  });
  const preview = new FontPreview({} as FontWorkerPool, async (operation, buffers) => {
    calls.push(operation);
    if (operation === 'previewUpdate') {
      assert.equal(buffers[2].length, 0);
      assert.deepEqual(buffers[3], new Uint8Array([1, 2, 3, 4]));
    }
    if (operation === 'previewSource') await upload;
    return [new Uint8Array(operation === 'layout' ? 32 : 4)];
  });
  const source = {
    sizes: [12],
    levels: [{ glyphList: [], runtimeMetrics: new Map() } as never],
    selectIndex: () => 0,
    atlasPixels: [new Uint8Array(4)],
    previewDirectory: new Uint8Array()
  };
  const geometry = previewGeometry(source, 12, 1, { size: 12, lineHeight: 16 });
  const render = () => preview.render(source, geometry, '', 12);
  const first = assert.rejects(render(), { name: 'AbortError' });
  await Promise.resolve();
  assert.deepEqual(calls, ['previewSource']);
  const second = assert.rejects(render(), { name: 'AbortError' });
  const last = render();
  release();
  await Promise.all([first, second, last]);
  await render();
  assert.deepEqual(calls, ['previewSource', 'layout', 'preview', 'preview']);
  await preview.render(
    { ...source, atlasPixels: [...source.atlasPixels, new Uint8Array([1, 2, 3, 4])] },
    geometry,
    '',
    12
  );
  assert.deepEqual(calls.slice(-2), ['previewUpdate', 'preview']);
  preview.dispose();
});

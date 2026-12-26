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

import assert from 'node:assert/strict';
import test from 'node:test';

import type { FontWorkerPool } from '../FontWorkerPool';
import { createPreview, previewGeometry } from '../preview';

test('preview selects a mip from zoom and preserves fractional scale and baseline offsets', () => {
  const source = {
    sizes: [12, 24],
    levels: [],
    selectIndex: (size: number) => (size < 16 ? 0 : 1),
    atlasPixels: [],
    previewDirectory: new Uint8Array()
  };
  const output = { size: 24, lineHeight: 30 };
  const geometry = previewGeometry(source, 15, 1, output);
  assert.equal(geometry.layerScale, 1.25);
  assert.equal(geometry.drawYOffset, 1.875);
  assert.equal(geometry.sizeRatio, 0.625);
  assert.equal(previewGeometry(source, 15, 2, output).levelIndex, 1);
});

test('a superseded frame shares a pending upload, and a replacement source cancels it', async () => {
  let uploads = 0;
  const pool = {
    run: (_kind: string, _input: unknown, signal: AbortSignal) =>
      new Promise<void>((_, reject) => {
        uploads++;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })
  };
  const preview = createPreview(pool as unknown as FontWorkerPool);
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

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { PNG } from 'pngjs';

import { NativeTools } from '../../../../project/src/native-tools';

test('native margins preserve straight RGB and alpha across wide font and sprite pages', async (t) => {
  const tools = new NativeTools(
    fileURLToPath(new URL('../../../../../native/target/release/manticore-tools', import.meta.url))
  );
  const dir = await mkdtemp(join(tmpdir(), 'atlas-margins-'));
  t.after(async () => {
    tools.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const pixels = new Uint8Array(4096 * 5 * 4);
  pixels.set([111, 57, 128, 127], (2 * 4096 + 2) * 4);
  for (const name of ['font', 'atlas']) {
    await tools.encodePages(
      dir,
      [
        {
          name,
          assetId: 1,
          subfolder: name === 'font' ? 'generated' : undefined,
          width: 4096,
          height: 5,
          pixels,
          marginsApplied: false,
          sprites: [{ x: 2, y: 2, width: 4092, height: 1, scaleFix: false }]
        }
      ],
      () => {}
    );
    const preview = PNG.sync.read(await readFile(join(dir, name + '.preview.png')));
    assert.deepEqual([...preview.data.slice(-4)], [111, 57, 128, 0]);
    assert.deepEqual([...pixels.slice(-4)], [0, 0, 0, 0]);
    for (const ext of ['dxt5', 'etc2']) assert.equal((await readFile(join(dir, name + '.' + ext))).length, 4096 * 8);
  }
});

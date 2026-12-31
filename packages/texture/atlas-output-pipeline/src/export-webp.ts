import { mkdir, readdir, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PNG } from 'pngjs';

import { AtlasOutputPipeline } from './node';

const [kind, source, destination] = process.argv.slice(2);
if ((kind !== 'sprite' && kind !== 'font') || !source || !destination)
  throw new Error('Expected sprite|font <asset directory> <new output directory>');
const root = process.env.INIT_CWD ?? process.cwd();
const asset = resolve(root, source);
const directory = resolve(root, destination);
const input = kind === 'sprite' ? asset : join(asset, 'generated');
const entries = kind === 'font' ? await readdir(input) : [];
const names =
  kind === 'sprite' ? ['atlas'] : entries.filter((name) => name.endsWith('.mbf')).map((name) => basename(name, '.mbf'));
if (!names.length) throw new Error('No generated bitmap font pages');
const pipeline = new AtlasOutputPipeline(fileURLToPath(new URL('../dist/worker.mjs', import.meta.url)), {
  output: kind === 'sprite' ? 'sprite-webp' : 'font-webp',
  projectPath: asset,
  resolveDirectory: () => directory
});
await mkdir(directory);
for (const name of names) {
  const preview = name + '.preview.png';
  const file = kind === 'sprite' || entries.includes(preview) ? preview : name + '.png';
  const { width, height, data } = PNG.sync.read(await readFile(join(input, file)));
  await pipeline.exportAtlasImages(
    [{ name, assetId: Number(basename(asset)), width, height, pixels: new Uint8Array(data), marginsApplied: true }],
    asset
  );
  console.log(join(directory, name + '.webp'));
}

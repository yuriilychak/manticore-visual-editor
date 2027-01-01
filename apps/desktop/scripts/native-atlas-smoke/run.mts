import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import { createCanvas } from '@napi-rs/canvas';
import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { createServer } from 'vite';

import { type BenchmarkName, CASES } from './cases';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const ELECTRON: string = createRequire(import.meta.url)('electron');

async function generate(root: string, native: boolean, benchmark?: BenchmarkName) {
  const profile = await mkdtemp(join(root, native ? 'native-' : 'browser-'));
  if (benchmark) {
    const { size } = CASES[benchmark];
    const tile = new PNG({ width: size, height: size });
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        tile.data[i] = x % 256;
        tile.data[i + 1] = y % 256;
        tile.data[i + 2] = (x ^ y) % 256;
        tile.data[i + 3] = (x + y) % 64 ? 255 : 128;
      }
    }
    await writeFile(join(profile, 'tile.png'), PNG.sync.write(tile));
  } else {
    for (const [width, height] of [
      [28, 12],
      [12, 28]
    ]) {
      const canvas = createCanvas(width, height);
      const context = canvas.getContext('2d');
      context.fillStyle = '#808080';
      context.fillRect(0, 0, width, height);
      const format = width === 28 ? 'jpeg' : 'webp';
      // Skia embeds an ICC profile by default. Exercise the non-color-managed decoders.
      const bytes = format === 'jpeg' ? canvas.encodeSync('jpeg') : canvas.encodeSync('webp');
      const marker = bytes.indexOf(format === 'jpeg' ? 'ICC_PROFILE' : 'ICCP');
      let plain = bytes;
      if (marker >= 0 && format === 'jpeg') {
        const end = marker - 2 + bytes.readUInt16BE(marker - 2);
        plain = Buffer.concat([bytes.subarray(0, marker - 4), bytes.subarray(end)]);
      } else if (marker >= 0) {
        const frame = bytes.indexOf('VP8 ', marker);
        assert.ok(frame > marker);
        plain = Buffer.concat([bytes.subarray(0, 12), bytes.subarray(frame)]);
        plain.writeUInt32LE(plain.length - 8, 4);
      }
      await writeFile(join(profile, width + '.' + format), plain);
      const image = new PNG({ width, height });
      for (let i = 0; i < image.data.length; i += 4)
        image.data.set([width * 8, height * 8, i % 256, i % 12 ? 255 : 128], i);
      await writeFile(join(profile, 'gray-' + width + '.png'), PNG.sync.write(image, { colorType: 0 }));
      await writeFile(join(profile, width + '.png'), PNG.sync.write(image));
    }
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(ELECTRON, [join(root, 'main.cjs')], {
      stdio: 'inherit',
      env: {
        ...process.env,
        ATLAS_SMOKE_MAIN: join(ROOT, '../../dist/main.cjs'),
        ATLAS_BENCHMARK: benchmark ?? '',
        ATLAS_SMOKE_PORT: new URL(server.resolvedUrls!.local[0]).port,
        ATLAS_SMOKE_PROFILE: profile,
        MANTICORE_VERIFY_MTA: benchmark ? '0' : '1',
        ATLAS_SMOKE_NATIVE_DECODE: native ? '1' : '0'
      }
    });
    child.once('error', reject);
    child.once('exit', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`Atlas smoke test failed (${signal ?? code})`))
    );
  });
  const ids: Record<string, number> = JSON.parse(await readFile(join(profile, 'atlas-ids'), 'utf8'));
  return (name: string) => join(profile, name, 'src/assets', String(ids[name]).padStart(5, '0'));
}

const server = await createServer({
  root: ROOT,
  configFile: join(ROOT, '../../vite.config.ts'),
  server: { host: '127.0.0.1', port: 5173, strictPort: false, hmr: false }
});
const root = await mkdtemp(join(tmpdir(), 'atlas-smoke-'));
try {
  await build({
    entryPoints: [join(ROOT, 'main.mts')],
    outfile: join(root, 'main.cjs'),
    platform: 'node',
    format: 'cjs'
  });
  await server.listen();
  const benchmarks: (BenchmarkName | undefined)[] = process.argv.includes('--benchmark')
    ? (Object.keys(CASES) as BenchmarkName[])
    : [undefined];
  for (const benchmark of benchmarks) {
    const names = benchmark ? [benchmark] : ['Sprites', 'Polygons', 'Formats', 'Fonts', 'Grayscale'];
    const browser = await generate(root, false, benchmark);
    const native = await generate(root, true, benchmark);
    for (const name of names)
      for (const file of name === 'Fonts'
        ? ['font', 'font-1'].flatMap((page) =>
            ['mbf', 'preview.png', 'webp', 'dxt5', 'etc2'].map((ext) => 'generated/' + page + '.' + ext)
          )
        : ['quad.json', 'atlas.mta', 'atlas.preview.png', 'atlas.webp', 'atlas.dxt5', 'atlas.etc2']) {
        const reference = await readFile(join(browser(name), file));
        const actual = await readFile(join(native(name), file));
        if (benchmark && file === 'quad.json') {
          const { width, height, items } = JSON.parse(actual.toString());
          const { side, count } = CASES[benchmark];
          assert.deepEqual([width, height, items.length], [side, side, count]);
        }
        if (name === 'Fonts' && file.endsWith('.png')) {
          const a = PNG.sync.read(reference),
            b = PNG.sync.read(actual);
          assert.deepEqual([a.width, a.height], [b.width, b.height]);
          assert.deepEqual(a.data, b.data);
          continue;
        }
        if (file.endsWith('.webp') && !reference.equals(actual)) {
          // Compare decoded pixels if the encoded streams differ.
          const decoder = await createDecoder({
            wasmBinary: await readFile(new URL(import.meta.resolve('@jsquash/webp/codec/dec/webp_dec.wasm')))
          });
          const a = decoder.decode(reference),
            b = decoder.decode(actual);
          assert.ok(a && b && a.width === b.width && a.height === b.height);
          assert.deepEqual(a.data, b.data, name + ' decoded WebP differs');
          console.log(name, file, 'decoded pixels match', reference.length, actual.length);
          continue;
        }
        assert.ok(reference.length && reference.equals(actual), name + '/' + file + ' differs');
        console.log(name, file, actual.length, 'bytes match');
      }
  }
} finally {
  await server.close();
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}

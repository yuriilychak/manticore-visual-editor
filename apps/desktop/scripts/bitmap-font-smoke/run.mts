import { build as bundle } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { build } from 'vite';

const electron: string = createRequire(import.meta.url)('electron');
const root = fileURLToPath(new URL('.', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'bitmap-font-smoke-'));
try {
  const packages = join(root, '../../../../packages');
  await bundle({
    entryPoints: {
      main: join(root, 'main.ts'),
      preload: join(root, 'preload.ts')
    },
    outdir: profile,
    platform: 'node',
    bundle: true,
    format: 'cjs',
    external: ['electron', '@manticore/project/asset-worker', createRequire(import.meta.url).resolve('@napi-rs/canvas')]
  });
  await bundle({
    entryPoints: [join(packages, 'texture/atlas-output-pipeline/src/worker.ts')],
    outfile: join(profile, 'atlas-worker.mjs'),
    platform: 'node',
    target: 'node20',
    bundle: true,
    format: 'esm',
    loader: { '.wasm': 'binary' }
  });
  const workers = Number(process.env.FONT_SMOKE_WORKERS);
  const variable = process.env.FONT_SMOKE_VARIABLE;
  await build({
    define: {
      __VARIABLE_FONT__: JSON.stringify(variable ? (await readFile(variable)).toString('base64') : ''),
      ...(workers ? { 'navigator.hardwareConcurrency': String(workers + 1) } : {})
    },
    root,
    configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
    build: { outDir: join(profile, 'build'), emptyOutDir: false, minify: false },
    logLevel: 'warn'
  });
  await new Promise<void>((resolve, reject) => {
    const child = spawn(electron, [join(profile, 'main.js')], {
      env: { ...process.env, FONT_SMOKE_PROFILE: profile },
      stdio: 'inherit'
    });
    child.once('error', reject);
    child.once('exit', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`Editor smoke test failed (${signal ?? code})`))
    );
  });
} finally {
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}

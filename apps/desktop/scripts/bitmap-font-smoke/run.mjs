import electron from 'electron';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'bitmap-font-smoke-'));
try {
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
  await new Promise((resolve, reject) => {
    const child = spawn(electron, [join(root, 'main.mjs')], {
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

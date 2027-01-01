import { app } from 'electron';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { readdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import { clearInterval, setInterval, setTimeout } from 'node:timers';

const BENCHMARK = process.env.ATLAS_BENCHMARK;
function sampleRss() {
  // Electron tracks Chromium processes but not our directly spawned Rust child.
  const pids = new Set(app.getAppMetrics().map(({ pid }) => pid));
  const children = readFileSync(`/proc/self/task/${process.pid}/children`, 'utf8');
  for (const pid of children.trim().split(/\s+/)) if (pid) pids.add(Number(pid));
  let kib = 0;
  for (const pid of pids) {
    try {
      const status = readFileSync(`/proc/${pid}/status`, 'utf8');
      kib += Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error;
    }
  }
  return Math.round(kib / 1024);
}

const PROFILE = process.env.ATLAS_SMOKE_PROFILE;
if (!PROFILE) throw new Error('Missing test profile');
app.setPath('userData', PROFILE);
app.once('browser-window-created', (_event, window) => {
  window.hide();
  window.webContents.on('console-message', ({ message }) => console.log(message));
  window.webContents.once('did-finish-load', async () => {
    try {
      const native = process.env.MANTICORE_NATIVE_ATLAS === '1';
      if (BENCHMARK) {
        window.webContents.closeDevTools();
        const run = (expression) => window.webContents.executeJavaScript(expression);
        const id = await run(
          `import('/benchmark.ts').then(m => m.prepare(${JSON.stringify(PROFILE)}, ${JSON.stringify(BENCHMARK)}))`
        );
        const baseline = sampleRss();
        const results = [];
        for (let index = 0; index < 4; index++) {
          let peak = sampleRss();
          const timer = setInterval(() => {
            peak = Math.max(peak, sampleRss());
          }, 25);
          try {
            const ms = await run(`import('/benchmark.ts').then(m => m.measure(${native}))`);
            results.push({ ms, peak: Math.max(peak, sampleRss()) });
          } finally {
            clearInterval(timer);
          }
        }
        console.log('ATLAS_BENCH', JSON.stringify({ name: BENCHMARK, native, baseline, results }));
        if (native && BENCHMARK === 'Large') {
          const dir = join(PROFILE, BENCHMARK, 'src/assets', String(id).padStart(5, '0'));
          const output = join(dir, 'atlas.webp');
          const previous = await stat(output);
          await run("import('/benchmark.ts').then(m => m.checkCancellation())");
          if (
            (await stat(output)).ino !== previous.ino ||
            (await readdir(dir)).some((name) => name.startsWith('.atlas-'))
          )
            throw new Error('Cancellation changed saved files or left staging behind');
          console.log('Atlas cancellation and recovery passed');
        }
        await writeFile(join(PROFILE, 'atlas-ids'), JSON.stringify({ [BENCHMARK]: id }));
        app.quit();
        return;
      }
      const id = await window.webContents.executeJavaScript(
        `import('/fixture.ts').then(module => module.generate(${JSON.stringify(PROFILE)}, ${native}))`
      );
      await writeFile(join(PROFILE, 'atlas-ids'), JSON.stringify(id));
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
setTimeout(
  () => {
    console.error('Atlas smoke test timed out');
    app.exit(1);
  },
  BENCHMARK ? 600000 : 90000
);
createRequire(import.meta.url)('../../dist/main.cjs');

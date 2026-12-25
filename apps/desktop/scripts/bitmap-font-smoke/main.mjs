import { app, BrowserWindow, ipcMain } from 'electron';
import console from 'node:console';
import path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import process from 'node:process';
import { setTimeout } from 'node:timers';
app.setPath('userData', process.env.FONT_SMOKE_PROFILE);
app.whenReady().then(async () => {
  const profile = process.env.FONT_SMOKE_PROFILE;
  const require = createRequire(import.meta.url);
  const project = require(path.join(profile, 'project.js'));
  const { registerAtlasOutput } = require(path.join(profile, 'output.js'));
  const projectPath = path.join(profile, 'project');
  await project.createProject(projectPath, 'Smoke');
  const { id } = await project.createProjectBitmapFont(projectPath, 2, 'Test');
  await project.saveProjectBitmapFontData(projectPath, id, new Uint8Array([1]));
  const directory = path.join(projectPath, 'src/assets', String(id).padStart(5, '0'), 'generated');
  ipcMain.handle('smoke:fixture', () => ({ projectPath, id }));
  ipcMain.handle('smoke:read', async () =>
    Promise.all(
      (await readdir(directory))
        .sort()
        .map(async (name) => ({ name, data: await readFile(path.join(directory, name)) }))
    )
  );
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 960,
    webPreferences: { backgroundThrottling: false, preload: path.join(profile, 'preload.js') }
  });
  registerAtlasOutput(ipcMain)(win.webContents, projectPath);
  win.webContents.on('console-message', ({ message: text }) => {
    console.log(text);
    if (text === 'SMOKE_PASS') {
      const renderer = app.getAppMetrics().find((metric) => metric.pid === win.webContents.getOSProcessId());
      console.log('PROFILE renderer peak KiB', renderer?.memory.peakWorkingSetSize);
      app.exit(0);
    }
    if (text.startsWith('SMOKE_FAIL')) app.exit(1);
  });
  win.webContents.on('render-process-gone', () => app.exit(1));
  setTimeout(() => {
    console.error('Smoke test timed out');
    app.exit(1);
  }, 90000);
  await win.loadFile(path.join(process.env.FONT_SMOKE_PROFILE, 'build/index.html'));
});

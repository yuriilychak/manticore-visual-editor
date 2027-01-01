import { app, BrowserWindow, ipcMain } from 'electron';
import console from 'node:console';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';

import { registerAtlasOutput } from '../../../../packages/project/src/atlas-output';
import { NativeTools } from '../../../../packages/project/src/native-tools';
import {
  createProject,
  createProjectBitmapFont,
  saveProjectBitmapFontData
} from '../../../../packages/project/src/project';

import { registerFontWorkers } from '../../src/font-worker';

const profile = process.env.FONT_SMOKE_PROFILE;
if (!profile) throw new Error('Missing smoke test profile directory');
app.setPath('userData', profile);
app.whenReady().then(async () => {
  const projectPath = path.join(profile, 'project');
  await createProject(projectPath, 'Smoke');
  const { id } = await createProjectBitmapFont(projectPath, 2, 'Test');
  await saveProjectBitmapFontData(projectPath, id, new Uint8Array([1]));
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
  const tools = new NativeTools(process.env.FONT_SMOKE_TOOLS!);
  app.on('will-quit', () => tools.stop());
  registerFontWorkers(ipcMain, tools);
  registerAtlasOutput(ipcMain, tools)(win.webContents, projectPath);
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
  await win.loadFile(path.join(profile, 'build/index.html'));
});

import { app, BrowserWindow } from 'electron';
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';
app.setPath('userData', process.env.FONT_SMOKE_PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 960,
    webPreferences: { backgroundThrottling: false }
  });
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

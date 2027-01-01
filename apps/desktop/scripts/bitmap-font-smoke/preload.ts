import { contextBridge, ipcRenderer } from 'electron';

import { createProjectBridge } from '../../../../packages/project/src/electron-preload';

import { createNativeFonts } from '../../src/font-preload';

import type { SmokeBridge } from './bridge';

contextBridge.exposeInMainWorld('atlasSmoke', {
  nativeFonts: createNativeFonts(ipcRenderer),
  fixture: () => ipcRenderer.invoke('smoke:fixture'),
  save: createProjectBridge(ipcRenderer).saveBitmapFontGeneration,
  read: () => ipcRenderer.invoke('smoke:read')
} satisfies SmokeBridge);

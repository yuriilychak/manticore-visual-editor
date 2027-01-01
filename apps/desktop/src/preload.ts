import { createProjectBridge } from '@manticore/project/electron-preload';
import type { AtlasAlgorithm, AtlasImage } from '@manticore/project/types';
import { contextBridge, ipcRenderer } from 'electron';

import { createNativeFonts } from './font-preload';

let packingSequence = 0;
async function packAtlas(
  images: readonly AtlasImage[],
  algorithm: AtlasAlgorithm = 'auto',
  progress?: (iteration: number) => void,
  jobId?: string
) {
  const token = ++packingSequence;
  const listener = (_event: Electron.IpcRendererEvent, id: number, iteration: number) => {
    if (id === token) progress?.(iteration);
  };
  ipcRenderer.on('atlas:packing-progress', listener);
  try {
    return await ipcRenderer.invoke('atlas:pack', images, algorithm, token, jobId);
  } finally {
    ipcRenderer.removeListener('atlas:packing-progress', listener);
  }
}

contextBridge.exposeInMainWorld('manticore', {
  nativeFonts:createNativeFonts(ipcRenderer),
  createWindow: (language: string) => ipcRenderer.invoke('window:create', language),
  ...createProjectBridge(ipcRenderer),
  packAtlas,
  platform: process.platform,
  selectProjectLocation: () => ipcRenderer.invoke('project:select-location'),
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizeChange: (listener: (isMaximized: boolean) => void) => {
      const handleMaximizeChange = (_event: Electron.IpcRendererEvent, isMaximized: boolean) => listener(isMaximized);

      ipcRenderer.on('window:maximize-change', handleMaximizeChange);

      return () => ipcRenderer.removeListener('window:maximize-change', handleMaximizeChange);
    },
    close: () => ipcRenderer.invoke('window:close')
  }
});

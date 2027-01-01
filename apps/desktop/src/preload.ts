import { createProjectBridge } from '@manticore/project/electron-preload';
import { contextBridge, ipcRenderer } from 'electron';

const NATIVE_ATLAS = process.argv.includes('--native-atlas');

let packingSequence = 0;
async function packPolygons(side: number, polygons: number[][], progress: (iteration: number) => void, jobId?: string) {
  const token = ++packingSequence;
  const listener = (_event: Electron.IpcRendererEvent, id: number, iteration: number) => {
    if (id === token) progress(iteration);
  };
  ipcRenderer.on('atlas:packing-progress', listener);
  try {
    return await ipcRenderer.invoke('atlas:pack-polygons', side, polygons, token, jobId);
  } finally {
    ipcRenderer.removeListener('atlas:packing-progress', listener);
  }
}

contextBridge.exposeInMainWorld('manticore', {
  createWindow: (language: string) => ipcRenderer.invoke('window:create', language),
  ...createProjectBridge(ipcRenderer, NATIVE_ATLAS),
  packPolygons: NATIVE_ATLAS ? packPolygons : undefined,
  packQuad: NATIVE_ATLAS ? (images: unknown, jobId?: string) => ipcRenderer.invoke('atlas:pack-quad', images, jobId) : undefined,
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

const { contextBridge, ipcRenderer } = require('electron');
const { createProjectBridge } = require('../../../../packages/project/src/electron-preload');

contextBridge.exposeInMainWorld('atlasSmoke', {
  fixture: () => ipcRenderer.invoke('smoke:fixture'),
  save: createProjectBridge(ipcRenderer).saveBitmapFontGeneration,
  read: () => ipcRenderer.invoke('smoke:read')
});

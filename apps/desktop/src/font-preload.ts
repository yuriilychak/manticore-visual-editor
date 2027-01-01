import type { NativeFonts } from '@snowb/font-engine';
import type { IpcRenderer } from 'electron';

export function createNativeFonts(ipc: IpcRenderer): NativeFonts {
  return {
    compose: (operation, inputs) => ipc.invoke('fonts:compose', operation, inputs),
    open: (bytes, fallback) => ipc.invoke('fonts:request', 'open', bytes, fallback),
    validate: (bytes) => ipc.invoke('fonts:request', 'validate', bytes),
    raster: (job) => ipc.invoke('fonts:request', 'raster', job),
    pairs: (job) => ipc.invoke('fonts:request', 'pairs', job),
    close: () => ipc.invoke('fonts:close')
  };
}

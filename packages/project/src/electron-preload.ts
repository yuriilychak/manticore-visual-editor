import type { IpcRenderer } from 'electron';

import type { DecodeSpriteCrop, ProjectContent, SpriteCrop } from './types';
import type { BitmapFontGeneratedFile, BitmapFontImageAsset } from './project';
import type { ImagePreparation, ProjectImagePolygonSettingsInput } from './image-polygon-settings';
import type { ProjectImageInfo } from './image-info';
import type { ProjectSpritesheets, ProjectTextureAtlasQuad } from './types';

import type { AtlasOutputJob, AtlasOutputProgress } from '../../texture/atlas-output-pipeline/src/index';
import type { AtlasExport, NativeExport } from './atlas-output';

let sequence = 0;
async function exportAtlas(ipc: IpcRenderer, projectPath: string, request: AtlasExport | NativeExport, progress: (event: AtlasOutputProgress) => void, jobId?: string, decode?: DecodeSpriteCrop) {
  const token = String(++sequence);
  const received = new Set<AtlasOutputProgress['step']>();
  const listener = (_event: Electron.IpcRendererEvent, id: string, event: AtlasOutputProgress) => {
    if (id !== token) return;
    if (request.kind === 'native-sprite') received.add(event.step);
    progress(event);
  };
  const onCrop = async (_event: Electron.IpcRendererEvent, id: string, sequence: number, crop: SpriteCrop) => {
    if (id !== token || !decode) return;
    try {
      ipc.send('project:decoded-crop', sequence, await decode(crop));
    } catch (error) {
      ipc.send('project:decoded-crop', sequence, error instanceof Error ? error.message : String(error));
    }
  };
  if (decode) ipc.on('project:decode-crop', onCrop);
  ipc.on('project:atlas-progress', listener);
  try {
    const result = await ipc.invoke('project:export-atlas', projectPath, request, token, jobId);
    if (request.kind !== 'native-sprite') return result;
    // The invoke response can overtake the separate progress channel on short jobs.
    // A native sprite export has one page and emits each stage once.
    for (const event of result.events as AtlasOutputProgress[]) {
      if (!received.has(event.step)) progress(event);
    }
    return result.rendered;
  } finally {
    if (decode) ipc.removeListener('project:decode-crop', onCrop);
    ipc.removeListener('project:atlas-progress', listener);
  }
}

export const createProjectBridge = (ipcRenderer: IpcRenderer) => ({
  cancelAtlas: (jobId: string) => ipcRenderer.invoke('atlas:cancel', jobId),
  renderSprites: (projectPath: string, id: number, quad: ProjectTextureAtlasQuad, inputVersions: Record<number, string>, progress: (event: AtlasOutputProgress) => void, jobId?: string, decode?: DecodeSpriteCrop, browser = false) =>
    exportAtlas(ipcRenderer, projectPath, { kind: 'native-sprite', id, quad, inputVersions, browser, canDecode: !!decode }, progress, jobId, decode),
  canCreateProject: (options: { name: string; parentPath: string }) =>
    ipcRenderer.invoke('project:can-create', options),
  createProject: (options: { name: string; parentPath: string }) => ipcRenderer.invoke('project:create', options),
  createProjectBundle: (projectPath: string, parentId: number, name: string) =>
    ipcRenderer.invoke('project:create-bundle', projectPath, parentId, name),
  createProjectAtlasFolder: (projectPath: string, parentId: number, name: string) =>
    ipcRenderer.invoke('project:create-atlas-folder', projectPath, parentId, name),
  createProjectBundleFolder: (projectPath: string, parentId: number, name: string) =>
    ipcRenderer.invoke('project:create-bundle-folder', projectPath, parentId, name),
  createProjectFolder: (projectPath: string, parentId: number, name: string) =>
    ipcRenderer.invoke('project:create-folder', projectPath, parentId, name),
  createProjectTextureAtlas: (projectPath: string, parentId: number, name: string) =>
    ipcRenderer.invoke('project:create-texture-atlas', projectPath, parentId, name),
  createProjectBitmapFont: (projectPath: string, parentId: number, name: string) =>
    ipcRenderer.invoke('project:create-bitmap-font', projectPath, parentId, name),
  deleteProjectContent: (projectPath: string, ids: number[]) =>
    ipcRenderer.invoke('project:delete-content', projectPath, ids),
  duplicateProjectContent: (projectPath: string, ids: number[], targetParentId?: number) =>
    ipcRenderer.invoke('project:duplicate-content', projectPath, ids, targetParentId),
  importAssets: (
    projectPath: string,
    bundleId: number,
    assets: Array<{ filePath: string; polygonSettings?: Uint8Array }>,
    jobId: string
  ) => ipcRenderer.invoke('project:import-assets', projectPath, bundleId, assets, jobId),
  applyImagePolygonSettings: (projectPath: string, id: number, settings: ProjectImagePolygonSettingsInput) =>
    ipcRenderer.invoke('project:apply-image-polygon-settings', projectPath, id, settings),
  saveImageInfo: (projectPath: string, id: number, imageInfo: ProjectImageInfo) =>
    ipcRenderer.invoke('project:save-image-info', projectPath, id, imageInfo),
  loadImportImages: (filePaths: string[]) => ipcRenderer.invoke('project:load-import-images', filePaths),
  loadImportFontPreviews: (filePaths: string[]) => ipcRenderer.invoke('project:load-import-font-previews', filePaths),
  prepareImage: (projectPath:string,id:number,options:ImagePreparation)=>ipcRenderer.invoke('project:prepare-image',projectPath,id,options),
  loadImageSource: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-image-source', projectPath, id),
  loadFontDetails: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-font-details', projectPath, id),
  loadFontSource: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-font-source', projectPath, id),
  loadBitmapFontData: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-bitmap-font-data', projectPath, id),
  loadBitmapFontStatus: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-bitmap-font-status', projectPath, id),
  saveBitmapFontData: (projectPath: string, id: number, data: Uint8Array, images?: BitmapFontImageAsset[]) =>
    ipcRenderer.invoke('project:save-bitmap-font-data', projectPath, id, data, images),
  saveBitmapFontGeneration: (projectPath: string, id: number, version: number, files: BitmapFontGeneratedFile[], jobs: AtlasOutputJob[], progress: (event: AtlasOutputProgress) => void) =>
    exportAtlas(ipcRenderer, projectPath, {kind:'font', id, version, files, jobs}, progress),
  hasAssetFolder: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:has-asset-folder', projectPath, id),
  openAssetFolder: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:open-asset-folder', projectPath, id),
  loadImageMetadata: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-image-metadata', projectPath, id),
  loadSpritesheets: (projectPath: string) => ipcRenderer.invoke('project:load-spritesheets', projectPath),
  loadTextureAtlas: (projectPath: string, id: number) =>
    ipcRenderer.invoke('project:load-texture-atlas', projectPath, id),
  moveProjectBundle: (projectPath: string, id: number, parentId: number) =>
    ipcRenderer.invoke('project:move-bundle', projectPath, id, parentId),
  moveProjectContent: (projectPath: string, id: number, parentId: number) =>
    ipcRenderer.invoke('project:move-content', projectPath, id, parentId),
  moveProjectFolder: (projectPath: string, id: number, parentId: number) =>
    ipcRenderer.invoke('project:move-folder', projectPath, id, parentId),
  onImportAssetsProgress: (
    listener: (jobId: string, result: { asset: ProjectContent | null; error: string | null; filePath: string }) => void
  ) => {
    const handleProgress = (
      _event: Electron.IpcRendererEvent,
      jobId: string,
      result: { asset: ProjectContent | null; error: string | null; filePath: string }
    ) => listener(jobId, result);
    ipcRenderer.on('project:import-assets-progress', handleProgress);
    return () => ipcRenderer.removeListener('project:import-assets-progress', handleProgress);
  },
  openProject: () => ipcRenderer.invoke('project:open'),
  renameProject: (projectPath: string, name: string) => ipcRenderer.invoke('project:rename', projectPath, name),
  renameProjectBundle: (projectPath: string, id: number, name: string) =>
    ipcRenderer.invoke('project:rename-bundle', projectPath, id, name),
  renameProjectAtlasFolder: (projectPath: string, id: number, name: string) =>
    ipcRenderer.invoke('project:rename-atlas-folder', projectPath, id, name),
  renameProjectBundleFolder: (projectPath: string, id: number, name: string) =>
    ipcRenderer.invoke('project:rename-bundle-folder', projectPath, id, name),
  renameProjectFolder: (projectPath: string, id: number, name: string) =>
    ipcRenderer.invoke('project:rename-folder', projectPath, id, name),
  renameProjectTextureAtlas: (projectPath: string, id: number, name: string) =>
    ipcRenderer.invoke('project:rename-texture-atlas', projectPath, id, name),
  renameProjectBitmapFont: (projectPath: string, id: number, name: string) =>
    ipcRenderer.invoke('project:rename-bitmap-font', projectPath, id, name),
  restoreLastOpenedProject: () => ipcRenderer.invoke('project:restore-last-opened'),
  saveTextureAtlas: (projectPath: string, id: number, job: AtlasOutputJob, quad: ProjectTextureAtlasQuad, progress: (event: AtlasOutputProgress) => void, inputVersions?: Record<number, string>, jobId?: string) =>
    exportAtlas(ipcRenderer, projectPath, {kind:'sprite', id, jobs:[job], quad, inputVersions}, progress, jobId),
  saveSpritesheets: (projectPath: string, spritesheets: ProjectSpritesheets) =>
    ipcRenderer.invoke('project:save-spritesheets', projectPath, spritesheets),
  selectImportFiles: () => ipcRenderer.invoke('project:select-import-files'),
  selectProjectLocation: () => ipcRenderer.invoke('project:select-location')
});

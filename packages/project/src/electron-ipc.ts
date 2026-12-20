import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import type { BrowserWindow, IpcMain, OpenDialogOptions, WebContents } from 'electron';

import {
  applyProjectImagePolygonSettings,
  createProject,
  createProjectBundle,
  createProjectAtlasFolder,
  createProjectBundleFolder,
  createProjectFolder,
  createProjectTextureAtlas,
  createProjectBitmapFont,
  deleteProjectContent,
  duplicateProjectContent,
  getProjectInfo,
  importProjectAssets,
  loadProjectFontDetails,
  loadProjectFontSource,
  loadProjectBitmapFontData,
  loadProjectBitmapFontStatus,
  isAssetName,
  loadProjectImageMetadata,
  loadProjectImageSource,
  saveProjectImageInfo,
  saveProjectBitmapFontData,
  saveProjectBitmapFontGeneration,
  loadProjectSpritesheets,
  loadProjectTextureAtlas,
  moveProjectBundle,
  moveProjectContent,
  moveProjectFolder,
  renameProject,
  renameProjectBundle,
  renameProjectAtlasFolder,
  renameProjectBundleFolder,
  renameProjectFolder,
  renameProjectTextureAtlas,
  renameProjectBitmapFont,
  saveProjectTextureAtlas,
  saveProjectSpritesheets
} from './index';
import type { ImportProjectAsset, ProjectInfo } from './index';
import type { ProjectImagePolygonSettingsInput } from './image-polygon-settings';
import type { ProjectImageInfo } from './image-info';
import { createFontPreview } from './import-asset-file-pool/font-preview';
import type { ProjectSpritesheets, ProjectTextureAtlasFiles, ProjectTextureAtlasQuad } from './types';

type RegisterProjectIpcOptions = {
  dialog: {
    showOpenDialog: (
      window: BrowserWindow | undefined,
      options: OpenDialogOptions
    ) => ReturnType<typeof import('electron').dialog.showOpenDialog>;
  };
  getWindow: (sender: WebContents) => BrowserWindow | null;
  ipcMain: IpcMain;
  onProjectOpened: (projectPath: string) => Promise<void>;
  restoreLastOpenedProject: () => Promise<{ error?: string; project: ProjectInfo | null }>;
};

const getDialogResult = async (
  dialog: RegisterProjectIpcOptions['dialog'],
  window: BrowserWindow | null,
  options: OpenDialogOptions
) => dialog.showOpenDialog(window ?? undefined, options);

export const registerProjectIpcHandlers = ({
  dialog,
  getWindow,
  ipcMain,
  onProjectOpened,
  restoreLastOpenedProject
}: RegisterProjectIpcOptions): void => {
  ipcMain.handle('project:select-location', async (event) => {
    const result = await getDialogResult(dialog, getWindow(event.sender), {
      properties: ['createDirectory', 'openDirectory']
    });
    return result.canceled ? '' : (result.filePaths[0] ?? '');
  });
  ipcMain.handle('project:create', async (_event, { name, parentPath }: { name: string; parentPath: string }) => {
    const projectName = name.trim();
    if (!isAssetName(projectName) || projectName === '.' || projectName === '..' || /[\\/]/.test(projectName))
      throw new Error('Project name is invalid.');
    const projectPath = path.resolve(parentPath, projectName);
    if (path.dirname(projectPath) !== path.resolve(parentPath)) throw new Error('Project path is invalid.');
    await createProject(projectPath, projectName);
    await onProjectOpened(projectPath);
    return getProjectInfo(projectPath);
  });
  ipcMain.handle('project:open', async (event) => {
    const result = await getDialogResult(dialog, getWindow(event.sender), { properties: ['openDirectory'] });
    const projectPath = result.canceled ? '' : (result.filePaths[0] ?? '');
    if (!projectPath) return { content: [], name: '', path: '', version: 0 };
    try {
      const project = await getProjectInfo(projectPath);
      await onProjectOpened(projectPath);
      return project;
    } catch {
      throw new Error('The selected folder is not a valid Manticore project.');
    }
  });
  ipcMain.handle('project:restore-last-opened', restoreLastOpenedProject);
  ipcMain.handle('project:select-import-files', async (event) => {
    const result = await getDialogResult(dialog, getWindow(event.sender), {
      filters: [
        {
          extensions: ['avif', 'bmp', 'eot', 'gif', 'jpeg', 'jpg', 'otf', 'png', 'svg', 'ttf', 'webp', 'woff', 'woff2'],
          name: 'Images and fonts'
        }
      ],
      properties: ['multiSelections', 'openFile']
    });
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle('project:load-import-images', async (_event, filePaths: string[]) =>
    Promise.all(
      filePaths.map(async (filePath) => {
        const type = (
          {
            '.avif': 'image/avif',
            '.bmp': 'image/bmp',
            '.gif': 'image/gif',
            '.jpeg': 'image/jpeg',
            '.jpg': 'image/jpeg',
            '.png': 'image/png',
            '.svg': 'image/svg+xml',
            '.webp': 'image/webp'
          } as Record<string, string | undefined>
        )[path.extname(filePath).toLocaleLowerCase()];
        if (!type) throw new Error('Image type is not supported.');
        const content = await readFile(filePath);
        return {
          content: content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength),
          name: path.basename(filePath),
          path: filePath,
          type
        };
      })
    )
  );
  ipcMain.handle('project:load-import-font-previews', async (_event, filePaths: string[]) => {
    const previews = await Promise.allSettled(
      filePaths.map(async (filePath) => {
        const content = await createFontPreview(filePath);
        return {
          content: content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength),
          path: filePath
        };
      })
    );
    return previews.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  });
  ipcMain.handle('project:load-image-source', (_event, projectPath: string, id: number) =>
    loadProjectImageSource(projectPath, id)
  );
  ipcMain.handle('project:load-font-details', (_event, projectPath: string, id: number) =>
    loadProjectFontDetails(projectPath, id)
  );
  ipcMain.handle('project:load-font-source', (_event, projectPath: string, id: number) =>
    loadProjectFontSource(projectPath, id)
  );
  ipcMain.handle('project:load-bitmap-font-data', (_event, projectPath: string, id: number) =>
    loadProjectBitmapFontData(projectPath, id)
  );
  ipcMain.handle('project:load-bitmap-font-status', (_event, projectPath: string, id: number) =>
    loadProjectBitmapFontStatus(projectPath, id)
  );
  ipcMain.handle('project:save-bitmap-font-data', (_event, projectPath: string, id: number, data: Uint8Array, images?: import('./project').BitmapFontImageAsset[]) =>
    saveProjectBitmapFontData(projectPath, id, data, images)
  );
  ipcMain.handle('project:save-bitmap-font-generation', (_event, projectPath: string, id: number, version: number, files: import('./project').BitmapFontGeneratedFile[]) =>
    saveProjectBitmapFontGeneration(projectPath, id, version, files)
  );
  ipcMain.handle('project:load-image-metadata', (_event, projectPath: string, id: number) =>
    loadProjectImageMetadata(projectPath, id)
  );
  ipcMain.handle(
    'project:apply-image-polygon-settings',
    (_event, projectPath: string, id: number, settings: ProjectImagePolygonSettingsInput) =>
      applyProjectImagePolygonSettings(projectPath, id, settings)
  );
  ipcMain.handle('project:save-image-info', (_event, projectPath: string, id: number, imageInfo: ProjectImageInfo) =>
    saveProjectImageInfo(projectPath, id, imageInfo)
  );
  ipcMain.handle('project:load-texture-atlas', (_event, projectPath: string, id: number) =>
    loadProjectTextureAtlas(projectPath, id)
  );
  ipcMain.handle('project:load-spritesheets', (_event, projectPath: string) => loadProjectSpritesheets(projectPath));
  ipcMain.handle(
    'project:save-texture-atlas',
    (_event, projectPath: string, id: number, files: ProjectTextureAtlasFiles, quad: ProjectTextureAtlasQuad) =>
      saveProjectTextureAtlas(projectPath, id, files, quad)
  );
  ipcMain.handle('project:save-spritesheets', (_event, projectPath: string, spritesheets: ProjectSpritesheets) =>
    saveProjectSpritesheets(projectPath, spritesheets)
  );
  ipcMain.handle(
    'project:import-assets',
    (event, projectPath: string, bundleId: number, assets: ImportProjectAsset[], jobId: string) =>
      importProjectAssets(projectPath, bundleId, assets, (result) =>
        event.sender.send('project:import-assets-progress', jobId, result)
      )
  );
  ipcMain.handle('project:delete-content', (_event, projectPath: string, ids: number[]) =>
    deleteProjectContent(projectPath, ids)
  );
  ipcMain.handle('project:duplicate-content', (_event, projectPath: string, ids: number[], targetParentId?: number) =>
    duplicateProjectContent(projectPath, ids, targetParentId)
  );
  ipcMain.handle('project:rename', (_event, projectPath: string, name: string) => renameProject(projectPath, name));
  ipcMain.handle('project:rename-bundle', (_event, projectPath: string, id: number, name: string) =>
    renameProjectBundle(projectPath, id, name)
  );
  ipcMain.handle('project:create-bundle', (_event, projectPath: string, parentId: number, name: string) =>
    createProjectBundle(projectPath, parentId, name)
  );
  ipcMain.handle('project:create-atlas-folder', (_event, projectPath: string, parentId: number, name: string) =>
    createProjectAtlasFolder(projectPath, parentId, name)
  );
  ipcMain.handle('project:create-bundle-folder', (_event, projectPath: string, parentId: number, name: string) =>
    createProjectBundleFolder(projectPath, parentId, name)
  );
  ipcMain.handle('project:create-texture-atlas', (_event, projectPath: string, parentId: number, name: string) =>
    createProjectTextureAtlas(projectPath, parentId, name)
  );
  ipcMain.handle('project:create-bitmap-font', (_event, projectPath: string, parentId: number, name: string) =>
    createProjectBitmapFont(projectPath, parentId, name)
  );
  ipcMain.handle('project:rename-bundle-folder', (_event, projectPath: string, id: number, name: string) =>
    renameProjectBundleFolder(projectPath, id, name)
  );
  ipcMain.handle('project:rename-atlas-folder', (_event, projectPath: string, id: number, name: string) =>
    renameProjectAtlasFolder(projectPath, id, name)
  );
  ipcMain.handle('project:rename-texture-atlas', (_event, projectPath: string, id: number, name: string) =>
    renameProjectTextureAtlas(projectPath, id, name)
  );
  ipcMain.handle('project:rename-bitmap-font', (_event, projectPath: string, id: number, name: string) =>
    renameProjectBitmapFont(projectPath, id, name)
  );
  ipcMain.handle('project:move-bundle', (_event, projectPath: string, id: number, parentId: number) =>
    moveProjectBundle(projectPath, id, parentId)
  );
  ipcMain.handle('project:move-content', (_event, projectPath: string, id: number, parentId: number) =>
    moveProjectContent(projectPath, id, parentId)
  );
  ipcMain.handle('project:create-folder', (_event, projectPath: string, parentId: number, name: string) =>
    createProjectFolder(projectPath, parentId, name)
  );
  ipcMain.handle('project:rename-folder', (_event, projectPath: string, id: number, name: string) =>
    renameProjectFolder(projectPath, id, name)
  );
  ipcMain.handle('project:move-folder', (_event, projectPath: string, id: number, parentId: number) =>
    moveProjectFolder(projectPath, id, parentId)
  );
  ipcMain.handle('project:can-create', async (_event, { name, parentPath }: { name: string; parentPath: string }) => {
    if (!isAssetName(name) || name === '.' || name === '..' || /[\\/]/.test(name))
      return { isAvailable: false, reason: 'invalid-name' };
    if (path.dirname(path.resolve(parentPath, name)) !== path.resolve(parentPath))
      return { isAvailable: false, reason: 'invalid-name' };
    try {
      await stat(path.resolve(parentPath, name));
      return { isAvailable: false, reason: 'already-exists' };
    } catch {
      return { isAvailable: true };
    }
  });
};

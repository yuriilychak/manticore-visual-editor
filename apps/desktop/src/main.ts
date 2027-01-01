import type { ImportProjectAsset, ProjectInfo } from '@manticore/project';
import type { ProjectImageInfo, ProjectImagePolygonSettingsInput } from '@manticore/project';
import type { ProjectSpritesheets } from '@manticore/project';
import {
  applyProjectImagePolygonSettings,
  createFontPreview,
  createProject,
  createProjectAtlasFolder,
  createProjectBitmapFont,
  createProjectBundle,
  createProjectBundleFolder,
  createProjectFolder,
  createProjectTextureAtlas,
  deleteProjectContent,
  duplicateProjectContent,
  getProjectAssetFolderPath,
  getProjectInfo,
  importProjectAssets,
  isAssetName,
  loadProjectBitmapFontData,
  loadProjectBitmapFontStatus,
  loadProjectFontDetails,
  loadProjectFontSource,
  loadProjectImageMetadata,
  loadProjectImageSource,
  loadProjectSpritesheets,
  loadProjectTextureAtlas,
  moveProjectBundle,
  moveProjectContent,
  moveProjectFolder,
  registerAtlasOutput,
  renameProject,
  renameProjectAtlasFolder,
  renameProjectBitmapFont,
  renameProjectBundle,
  renameProjectBundleFolder,
  renameProjectFolder,
  renameProjectTextureAtlas,
  saveProjectBitmapFontData,
  saveProjectImageInfo,
  saveProjectSpritesheets,
  withAtlasJob
} from '@manticore/project';
import { app, BrowserWindow, dialog, ipcMain, type OpenDialogOptions, shell } from 'electron';
import { readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { NativeTools } from './native-tools';

const IS_NATIVE_ATLAS = process.env.MANTICORE_NATIVE_ATLAS === '1' ||
  (process.env.MANTICORE_NATIVE_ATLAS === undefined && process.platform === 'linux' && process.arch === 'x64');
const IS_DEVELOPMENT = !app.isPackaged;
const WINDOW_ICON_PATH = path.join(__dirname, '../build/icon.png');

type RestoredProject = { error?: string; project: ProjectInfo | null };

const LAST_PROJECT_FILE_NAME = 'last-project.json';

async function createWindow(language?: string, restoreProject = false): Promise<void> {
  const window = new BrowserWindow({
    icon: IS_DEVELOPMENT ? WINDOW_ICON_PATH : undefined,
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    webPreferences: {
      additionalArguments: IS_NATIVE_ATLAS ? ['--native-atlas'] : [],
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, navigationUrl) => {
    const location = new URL(navigationUrl);
    const isAllowed = IS_DEVELOPMENT ? location.origin === 'http://127.0.0.1:5173' : location.protocol === 'file:';

    if (!isAllowed) event.preventDefault();
  });
  window.on('maximize', () => window.webContents.send('window:maximize-change', true));
  window.on('unmaximize', () => window.webContents.send('window:maximize-change', false));

  if (IS_DEVELOPMENT) {
    const url = new URL('http://127.0.0.1:5173');
    if (language) url.searchParams.set('language', language);
    if (restoreProject) url.searchParams.set('restoreProject', 'true');

    await window.loadURL(url.toString());
    window.webContents.openDevTools({ mode: 'detach' });
  } else {
    await window.loadFile(path.join(__dirname, 'renderer/index.html'), {
      query: { ...(language ? { language } : {}), ...(restoreProject ? { restoreProject: 'true' } : {}) }
    });
  }
}

function getWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender);
}

const getLastProjectFilePath = () => path.join(app.getPath('userData'), LAST_PROJECT_FILE_NAME);

async function storeLastOpenedProject(projectPath: string): Promise<void> {
  await writeFile(getLastProjectFilePath(), `${JSON.stringify({ path: projectPath })}\n`, 'utf8');
}

async function restoreLastOpenedProject(): Promise<RestoredProject> {
  let projectPath: unknown;

  try {
    ({ path: projectPath } = JSON.parse(await readFile(getLastProjectFilePath(), 'utf8')) as { path?: unknown });
  } catch (reason) {
    if ((reason as NodeJS.ErrnoException).code === 'ENOENT') return { project: null };
    return { error: 'The previously opened project could not be restored.', project: null };
  }

  try {
    if (typeof projectPath !== 'string' || !projectPath) throw new Error('Project path is invalid.');
    return { project: await getProjectInfo(projectPath) };
  } catch {
    await unlink(getLastProjectFilePath()).catch(() => undefined);
    return { error: 'The previously opened project is no longer available.', project: null };
  }
}

const NATIVE_TOOLS = IS_NATIVE_ATLAS
  ? new NativeTools(
      IS_DEVELOPMENT
        ? path.resolve(__dirname, '../../../native/target/release/manticore-tools')
        : path.join(process.resourcesPath, 'bin/manticore-tools')
    )
  : undefined;
if (NATIVE_TOOLS) {
  ipcMain.handle('atlas:pack-polygons', ({ sender }, side, polygons, token, jobId) =>
    withAtlasJob(sender, jobId, (signal) => NATIVE_TOOLS.packPolygons(side, polygons, (iteration) => {
      if (!sender.isDestroyed()) sender.send('atlas:packing-progress', token, iteration);
    }, signal))
  );
  ipcMain.handle('atlas:pack-quad', ({ sender }, images, jobId) =>
    withAtlasJob(sender, jobId, (signal) => NATIVE_TOOLS.packQuad(images, signal))
  );
  app.on('before-quit', () => NATIVE_TOOLS.stop());
}

ipcMain.handle('window:minimize', (event) => getWindow(event.sender)?.minimize());
ipcMain.handle('window:create', (_event, language: string) => createWindow(language));
ipcMain.handle('window:close', (event) => getWindow(event.sender)?.close());
ipcMain.handle('window:is-maximized', (event) => getWindow(event.sender)?.isMaximized() ?? false);
ipcMain.handle('window:toggle-maximize', (event) => {
  const window = getWindow(event.sender);
  if (!window) return false;

  if (window.isMaximized()) window.unmaximize();
  else window.maximize();

  return window.isMaximized();
});
const trackAtlasProject = registerAtlasOutput(
  ipcMain,
  NATIVE_TOOLS?.renderSprites.bind(NATIVE_TOOLS),
  NATIVE_TOOLS?.encodePage.bind(NATIVE_TOOLS),
  NATIVE_TOOLS?.prepareImage.bind(NATIVE_TOOLS)
);
ipcMain.handle('project:select-location', async (event) => {
  const options: OpenDialogOptions = {
    properties: ['createDirectory', 'openDirectory']
  };
  const parentWindow = getWindow(event.sender);
  const result = parentWindow
    ? await dialog.showOpenDialog(parentWindow, options)
    : await dialog.showOpenDialog(options);

  return result.canceled ? '' : (result.filePaths[0] ?? '');
});
ipcMain.handle('project:create', async (event, { name, parentPath }: { name: string; parentPath: string }) => {
  const projectName = name.trim();
  if (!isAssetName(projectName) || projectName === '.' || projectName === '..' || /[\\/]/.test(projectName))
    throw new Error('Project name is invalid.');

  const projectPath = path.resolve(parentPath, projectName);
  if (path.dirname(projectPath) !== path.resolve(parentPath)) throw new Error('Project path is invalid.');

  await createProject(projectPath, projectName);
  await storeLastOpenedProject(projectPath);
  const project = await getProjectInfo(projectPath);
  trackAtlasProject(event.sender, projectPath);
  return project;
});
ipcMain.handle('project:open', async (event) => {
  const options: OpenDialogOptions = { properties: ['openDirectory'] };
  const parentWindow = getWindow(event.sender);
  const result = parentWindow
    ? await dialog.showOpenDialog(parentWindow, options)
    : await dialog.showOpenDialog(options);
  const projectPath = result.canceled ? '' : (result.filePaths[0] ?? '');
  if (!projectPath) return { content: [], name: '', path: '', version: 0 };

  try {
    const project = await getProjectInfo(projectPath);
    await storeLastOpenedProject(projectPath);
    trackAtlasProject(event.sender, projectPath);
    return project;
  } catch {
    throw new Error('The selected folder is not a valid Manticore project.');
  }
});
ipcMain.handle('project:restore-last-opened', async (event) => {
  const restored = await restoreLastOpenedProject();
  if (restored.project) trackAtlasProject(event.sender, restored.project.path);
  return restored;
});
ipcMain.handle('project:select-import-files', async (event) => {
  const options: OpenDialogOptions = {
    filters: [
      {
        extensions: ['avif', 'bmp', 'eot', 'gif', 'jpeg', 'jpg', 'otf', 'png', 'svg', 'ttf', 'webp', 'woff', 'woff2'],
        name: 'Images and fonts'
      }
    ],
    properties: ['multiSelections', 'openFile']
  };
  const parentWindow = getWindow(event.sender);
  const result = parentWindow
    ? await dialog.showOpenDialog(parentWindow, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? [] : result.filePaths;
});
ipcMain.handle('project:load-import-images', async (_event, filePaths: string[]) => {
  const prepared = NATIVE_TOOLS && filePaths.length <= 16 ? await NATIVE_TOOLS.inspectImages(filePaths) : undefined;
  return Promise.all(
    filePaths.map(async (filePath,index) => {
      const extension = path.extname(filePath).toLocaleLowerCase();
      const type = {
        '.avif': 'image/avif',
        '.bmp': 'image/bmp',
        '.gif': 'image/gif',
        '.jpeg': 'image/jpeg',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.svg': 'image/svg+xml',
        '.webp': 'image/webp'
      }[extension];
      if (!type) throw new Error('Image type is not supported.');

      const image = prepared?.[index];
      if (image) return { ...image, name: path.basename(filePath), path:filePath, type };
      const content = await readFile(filePath);
      return {
        content: content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength),
        name: path.basename(filePath),
        path: filePath,
        type
      };
    })
  );
});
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
ipcMain.handle('project:save-bitmap-font-data', (_event, projectPath: string, id: number, data: Uint8Array, images?: import('@manticore/project').BitmapFontImageAsset[]) =>
  saveProjectBitmapFontData(projectPath, id, data, images)
);
ipcMain.handle('project:has-asset-folder', async (_event, projectPath: string, id: number) =>
  Boolean(await getProjectAssetFolderPath(projectPath, id))
);
ipcMain.handle('project:open-asset-folder', async (_event, projectPath: string, id: number) => {
  const folderPath = await getProjectAssetFolderPath(projectPath, id);
  if (!folderPath) throw new Error('Asset folder is unavailable.');
  const error = await shell.openPath(folderPath);
  if (error) throw new Error(error);
});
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
ipcMain.handle('project:save-spritesheets', (_event, projectPath: string, spritesheets: ProjectSpritesheets) =>
  saveProjectSpritesheets(projectPath, spritesheets)
);
ipcMain.handle(
  'project:import-assets',
  (event, projectPath: string, bundleId: number, assets: ImportProjectAsset[], jobId: string) =>
    importProjectAssets(projectPath, bundleId, assets, (result) =>
      event.sender.send('project:import-assets-progress', jobId, result),
      NATIVE_TOOLS?.importImages.bind(NATIVE_TOOLS)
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
  const projectPath = path.resolve(parentPath, name);
  if (path.dirname(projectPath) !== path.resolve(parentPath)) return { isAvailable: false, reason: 'invalid-name' };

  try {
    await stat(projectPath);
    return { isAvailable: false, reason: 'already-exists' };
  } catch {
    return { isAvailable: true };
  }
});

app.whenReady().then(() => createWindow(undefined, true));

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow(undefined, true);
});

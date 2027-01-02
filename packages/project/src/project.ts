import { cp, mkdir, mkdtemp, realpath, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AssetType } from './asset-type';
import { prepareAtlasMetadata } from './atlas/export';
import type { AtlasMetadata } from './atlas/metadata';

import {
  DEFAULT_BUNDLE_ID,
  DEFAULT_BUNDLE_NAME,
  DEFAULT_FOLDER_ID,
  INITIAL_PROJECT_VERSION
} from './constants';
import { createProjectContent } from './content';
import type { ProjectFontDetails, ProjectFontInfo } from './font-info';
import { readProjectImageMetadata, type ProjectImageMetadata } from './image-metadata';
import { DEFAULT_PROJECT_IMAGE_INFO, type ProjectImageInfo, validateProjectImageInfo } from './image-info';
import {
  createQuadPolygonSettings,
  deserializeProjectImagePolygonSettings,
  serializeProjectImagePolygonSettings,
  type ProjectImagePolygonSettings,
  type ProjectImagePolygonSettingsInput
} from './image-polygon-settings';
import { deleteImportAssetFiles, materializeImportAssetFiles } from './import-asset-file-pool';
import { ProjectConfigProxy } from './project-config-proxy';
import type {
  ProjectConfig,
  ProjectContent,
  ProjectInfo,
  ProjectSpritesheets,
  ProjectTextureAtlasFiles,
  ProjectTextureAtlasQuad
} from './types';
import { isAssetName, isU32 } from './validation';

function toProjectInfo(projectPath: string, config: ProjectConfig): ProjectInfo {
  return { content: config.content, name: config.name, path: projectPath, version: config.version };
}

export async function createProject(projectPath: string, name: string): Promise<void> {
  if (!isAssetName(name)) throw new Error('Project name must be 1 to 32 printable ASCII characters.');
  await mkdir(projectPath);

  const sourcePath = path.join(projectPath, 'src');
  await mkdir(sourcePath);
  const config: ProjectConfig = {
    content: [
      createProjectContent(DEFAULT_FOLDER_ID, '', 0, AssetType.ProjectFolder),
      createProjectContent(DEFAULT_BUNDLE_ID, DEFAULT_BUNDLE_NAME, DEFAULT_FOLDER_ID, AssetType.Bundle)
    ],
    name,
    version: INITIAL_PROJECT_VERSION
  };
  await writeFile(path.join(sourcePath, 'config.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

export async function getProjectInfo(projectPath: string): Promise<ProjectInfo> {
  const config = await ProjectConfigProxy.load(projectPath);
  await migrateProjectImageAssets(projectPath, config.content);

  return toProjectInfo(projectPath, { content: config.content, name: config.name, version: config.version });
}

type LegacyImageAsset = { format: string; height: number; pixels: Uint8Array; width: number };

const readLegacyImageAsset = (data: Uint8Array): LegacyImageAsset => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;
  const readString = () => {
    if (offset + 2 > data.byteLength) throw new Error('Image asset is invalid.');
    const length = view.getUint16(offset, true);
    offset += 2;
    if (offset + length > data.byteLength) throw new Error('Image asset is invalid.');
    const value = new TextDecoder().decode(data.subarray(offset, offset + length));
    offset += length;
    return value;
  };
  readString();
  readString();
  const format = readString();
  offset += 25;
  if (offset + 4 > data.byteLength) throw new Error('Image asset is invalid.');
  const polygonLength = view.getUint32(offset, true);
  offset += 4 + polygonLength * 2;
  if (offset + 8 > data.byteLength) throw new Error('Image asset is invalid.');
  const width = view.getUint32(offset, true);
  const height = view.getUint32(offset + 4, true);
  offset += 8;
  if (!width || !height || offset + width * height * 4 > data.byteLength) throw new Error('Image asset is invalid.');
  return { format, height, pixels: data.subarray(offset, offset + width * height * 4), width };
};

const getLegacyCrop = ({ height, pixels, width }: LegacyImageAsset) => {
  let minX = width,
    minY = height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < height; ++y)
    for (let x = 0; x < width; ++x) {
      if (pixels[(y * width + x) * 4 + 3] <= 1) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  return maxX < 0
    ? { height, width, x: 0, y: 0 }
    : { height: maxY - minY + 1, width: maxX - minX + 1, x: minX, y: minY };
};

/** Convert legacy persisted RGBA/preview payloads to the settings-only layout. */
async function migrateProjectImageAssets(projectPath: string, content: readonly ProjectContent[]): Promise<void> {
  await Promise.all(
    content
      .filter(({ type }) => type === AssetType.Image)
      .map(async ({ id }) => {
        const assetPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
        const settingsPath = path.join(assetPath, 'polygon-settings');
        try {
          const persisted = await readFile(settingsPath);
          const migrated = serializeProjectImagePolygonSettings(deserializeProjectImagePolygonSettings(persisted));
          if (persisted.length !== migrated.length || persisted.some((value, index) => value !== migrated[index]))
            await writeFile(settingsPath, migrated);
        } catch {
          const legacy = readLegacyImageAsset(await readFile(path.join(assetPath, 'asset')));
          const settings = createQuadPolygonSettings(
            {
              alphaThreshold: 1,
              crop: getLegacyCrop(legacy),
              maxPointCount: 256,
              minimalDistance: 8,
              polygonsApplied: false
            },
            { format: legacy.format, height: legacy.height, width: legacy.width }
          );
          await writeFile(settingsPath, serializeProjectImagePolygonSettings(settings));
        }
        await Promise.all([
          rm(path.join(assetPath, 'asset'), { force: true }),
          rm(path.join(assetPath, 'preview'), { force: true })
        ]);
      })
  );
}

export async function loadProjectImageSource(projectPath: string, id: number): Promise<ArrayBuffer> {
  if (!isU32(id)) throw new Error('Image ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.Image))
    throw new Error('Image is not in the project.');
  const content = await readFile(path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'), 'source'));
  return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
}

export async function loadProjectFontDetails(projectPath: string, id: number): Promise<ProjectFontDetails> {
  if (!isU32(id)) throw new Error('Font ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.Font))
    throw new Error('Font is not in the project.');

  const assetPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
  const [info, preview] = await Promise.all([
    readFile(path.join(assetPath, 'font-info.json'), 'utf8'),
    readFile(path.join(assetPath, 'preview.png'))
  ]);
  return {
    info: JSON.parse(info) as ProjectFontInfo,
    preview: preview.buffer.slice(preview.byteOffset, preview.byteOffset + preview.byteLength)
  };
}

export async function loadProjectFontSource(projectPath: string, id: number): Promise<ArrayBuffer> {
  if (!isU32(id)) throw new Error('Font ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.Font))
    throw new Error('Font is not in the project.');
  const content = await readFile(path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'), 'source'));
  return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
}

export async function loadProjectBitmapFontData(projectPath: string, id: number): Promise<ArrayBuffer | null> {
  if (!isU32(id)) throw new Error('Bitmap font ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.BitmapFont))
    throw new Error('Bitmap font is not in the project.');
  try {
    const content = await readFile(path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'), 'project.mbfp'));
    return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export interface BitmapFontGenerationStatus {
  hasProject: boolean;
  projectVersion: number;
  generatedVersion: number | null;
}

const bitmapFontVersionPath = (projectPath: string, id: number) =>
  path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'), 'version.json');

async function readBitmapFontVersions(
  projectPath: string,
  id: number
): Promise<Pick<BitmapFontGenerationStatus, 'projectVersion' | 'generatedVersion'>> {
  try {
    const value: unknown = JSON.parse(await readFile(bitmapFontVersionPath(projectPath, id), 'utf8'));
    const versions = value as Record<string, unknown> | null;
    const projectVersion = versions?.projectVersion;
    const generatedVersion = versions?.generatedVersion;
    if (
      !versions ||
      typeof versions !== 'object' ||
      Array.isArray(versions) ||
      typeof projectVersion !== 'number' ||
      !Number.isSafeInteger(projectVersion) ||
      projectVersion < 1 ||
      (generatedVersion !== null &&
        (typeof generatedVersion !== 'number' ||
          !Number.isSafeInteger(generatedVersion) ||
          generatedVersion < 1 ||
          generatedVersion > projectVersion))
    )
      throw new Error('Bitmap font version metadata is invalid.');
    return { projectVersion, generatedVersion: generatedVersion as number | null };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { projectVersion: 1, generatedVersion: null };
    throw error;
  }
}

export async function loadProjectBitmapFontStatus(
  projectPath: string,
  id: number
): Promise<BitmapFontGenerationStatus> {
  const data = await loadProjectBitmapFontData(projectPath, id);
  if (data === null) return { hasProject: false, projectVersion: 0, generatedVersion: null };
  return { hasProject: true, ...(await readBitmapFontVersions(projectPath, id)) };
}

export interface BitmapFontImageAsset {
  fileName: string;
  buffer: Uint8Array;
}

export async function saveProjectBitmapFontData(
  projectPath: string,
  id: number,
  data: Uint8Array,
  images?: BitmapFontImageAsset[]
): Promise<void> {
  if (!isU32(id)) throw new Error('Bitmap font ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.BitmapFont))
    throw new Error('Bitmap font is not in the project.');
  const assetPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
  await mkdir(assetPath, { recursive: true });
  const previousData = await loadProjectBitmapFontData(projectPath, id);
  const previous =
    previousData === null
      ? { projectVersion: 0, generatedVersion: null }
      : await readBitmapFontVersions(projectPath, id);
  let imagesChanged = false;
  if (images) {
    const imagePath = path.join(assetPath, 'image-glyphs');
    await mkdir(imagePath, { recursive: true });
    const names = new Set<string>();
    const existingNames = await readdir(imagePath);
    for (const [index, image] of images.entries()) {
      const safeName = path.basename(image.fileName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'image';
      const name = `${String(index).padStart(5, '0')}-${safeName}`;
      names.add(name);
      const existing = await readFile(path.join(imagePath, name)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!existing?.equals(Buffer.from(image.buffer))) imagesChanged = true;
      await writeFile(path.join(imagePath, name), image.buffer);
    }
    for (const name of existingNames) {
      if (!names.has(name)) {
        imagesChanged = true;
        await rm(path.join(imagePath, name), { force: true });
      }
    }
  }
  const projectChanged = previousData === null || !Buffer.from(previousData).equals(Buffer.from(data)) || imagesChanged;
  await writeFile(path.join(assetPath, 'project.mbfp'), data);
  const projectVersion = previous.projectVersion + (projectChanged ? 1 : 0);
  await writeFile(
    bitmapFontVersionPath(projectPath, id),
    `${JSON.stringify({ projectVersion, generatedVersion: previous.generatedVersion }, null, 2)}\n`,
    'utf8'
  );
}

export async function markProjectBitmapFontGenerated(
  projectPath: string,
  id: number,
  generatedVersion: number
): Promise<void> {
  const status = await loadProjectBitmapFontStatus(projectPath, id);
  if (!status.hasProject) throw new Error('Bitmap font project has not been saved.');
  if (!Number.isSafeInteger(generatedVersion) || generatedVersion < 1 || generatedVersion > status.projectVersion)
    throw new Error('Generated bitmap font version is invalid.');
  await writeFile(
    bitmapFontVersionPath(projectPath, id),
    `${JSON.stringify({ projectVersion: status.projectVersion, generatedVersion }, null, 2)}\n`,
    'utf8'
  );
}

export interface BitmapFontGeneratedFile {
  name: string;
  data: Uint8Array;
}

type WriteAtlasPages = (stagingDirectory: string) => Promise<void>;

async function atlasAssetDirectory(projectPath: string, id: number) {
  if (!isU32(id)) throw new Error('Invalid atlas asset ID');
  let directory = await realpath(projectPath);
  for (const segment of ['src', 'assets', String(id).padStart(5, '0')]) {
    directory = path.join(directory, segment);
    if (segment !== 'src') await mkdir(directory, { recursive: true });
    if ((await realpath(directory)) !== directory) throw new Error('Invalid atlas asset directory');
  }
  return directory;
}

export async function saveProjectBitmapFontGeneration(
  projectPath: string,
  id: number,
  projectVersion: number,
  files: BitmapFontGeneratedFile[],
  writeImages?: WriteAtlasPages
): Promise<BitmapFontGenerationStatus> {
  const status = await loadProjectBitmapFontStatus(projectPath, id);
  if (!status.hasProject || status.projectVersion !== projectVersion)
    throw new Error('Bitmap font settings changed during generation. Generate again.');
  const names = new Set<string>();
  for (const file of files) {
    if (!/^font(?:-[1-9][0-9]*)?\.(?:mbf|preview\.png|webp)$/.test(file.name) || names.has(file.name) || !file.data?.length)
      throw new Error('Generated bitmap font file is invalid.');
    if (writeImages && !file.name.endsWith('.mbf')) throw new Error('Expected bitmap font metadata only.');
    names.add(file.name);
    if (writeImages) {
      for (const extension of ['preview.png', 'webp', 'dxt5', 'etc2']) names.add(file.name.slice(0, -3) + extension);
    }
  }
  if (!names.has('font.mbf') || !names.has('font.preview.png') || !names.has('font.webp'))
    throw new Error('Generated bitmap font is incomplete.');
  const sideIds = [...names].flatMap((name) => {
    const match = /^font-([1-9][0-9]*)\.mbf$/.exec(name);
    return match ? [Number(match[1])] : [];
  });
  if (
    sideIds.length > 64 ||
    sideIds.some(
      (side) =>
        !Number.isSafeInteger(side) ||
        side > 64 ||
        !names.has(`font-${side}.preview.png`) ||
        !names.has(`font-${side}.webp`)
    ) ||
    names.size !== (sideIds.length + 1) * (writeImages ? 5 : 3)
  )
    throw new Error('Generated bitmap font partitions are incomplete.');
  const assetPath = await atlasAssetDirectory(projectPath, id);
  const generated = path.join(assetPath, 'generated');
  const temporary = await mkdtemp(path.join(assetPath, '.generated-'));
  try {
    for (const file of files) await writeFile(path.join(temporary, file.name), file.data);
    if (writeImages) {
      await writeImages(temporary);
      const written = await readdir(temporary);
      if (written.length !== names.size || written.some((name) => !names.has(name)))
        throw new Error('Generated bitmap font is incomplete.');
    }
    const latest = await loadProjectBitmapFontStatus(projectPath, id);
    if (latest.projectVersion !== projectVersion)
      throw new Error('Bitmap font settings changed during generation. Generate again.');
    const previous = `${temporary}-previous`;
    let hadPrevious = false;
    try {
      await rename(generated, previous);
      hadPrevious = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    try {
      await rename(temporary, generated);
      await markProjectBitmapFontGenerated(projectPath, id, projectVersion);
    } catch (error) {
      await rm(generated, { recursive: true, force: true });
      if (hadPrevious) await rename(previous, generated);
      throw error;
    }
    if (hadPrevious) await rm(previous, { recursive: true, force: true }).catch(() => undefined);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return loadProjectBitmapFontStatus(projectPath, id);
}

export async function getProjectAssetFolderPath(projectPath: string, id: number): Promise<string | null> {
  if (!isU32(id)) return null;
  const config = await ProjectConfigProxy.load(projectPath);
  const item = config.content.find((content) => content.id === id);
  if (!item || ![AssetType.Image, AssetType.Font, AssetType.TextureAtlas, AssetType.BitmapFont].includes(item.type))
    return null;

  const folderPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
  try {
    return (await stat(folderPath)).isDirectory() ? folderPath : null;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function loadProjectImageMetadata(projectPath: string, id: number): Promise<ProjectImageMetadata> {
  if (!isU32(id)) throw new Error('Image ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.Image))
    throw new Error('Image is not in the project.');

  const assetPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
  const polygonStats = await stat(path.join(assetPath, 'polygon-settings'));
  const [sourceStats, settings, imageInfo] = await Promise.all([
    stat(path.join(assetPath, 'source')),
    readFile(path.join(assetPath, 'polygon-settings')).then(deserializeProjectImagePolygonSettings),
    readProjectImageInfo(assetPath)
  ]);
  return {
    ...readProjectImageMetadata(sourceStats.size, settings, imageInfo),
    atlasInputVersion: `${sourceStats.mtimeMs}/${polygonStats.mtimeMs}`
  };
}

async function readProjectImageInfo(assetPath: string): Promise<ProjectImageInfo> {
  try {
    const info = JSON.parse(await readFile(path.join(assetPath, 'image-info.json'), 'utf8')) as ProjectImageInfo;
    validateProjectImageInfo(info);
    return info;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return DEFAULT_PROJECT_IMAGE_INFO;
    throw error;
  }
}

export async function saveProjectImageInfo(
  projectPath: string,
  id: number,
  imageInfo: ProjectImageInfo
): Promise<ProjectImageMetadata> {
  if (!isU32(id)) throw new Error('Image ID is invalid.');
  validateProjectImageInfo(imageInfo);
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.Image))
    throw new Error('Image is not in the project.');

  const assetPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
  const previous = await readProjectImageInfo(assetPath);
  imageInfo = { ...imageInfo, internal: imageInfo.internal ?? previous.internal };
  if (previous.internal !== imageInfo.internal) await config.markTextureAtlasOutdatedByImage(id);
  await writeFile(path.join(assetPath, 'image-info.json'), `${JSON.stringify(imageInfo)}\n`, 'utf8');
  return loadProjectImageMetadata(projectPath, id);
}

export async function applyProjectImagePolygonSettings(
  projectPath: string,
  id: number,
  settings: ProjectImagePolygonSettingsInput
): Promise<ProjectImageMetadata> {
  if (!isU32(id)) throw new Error('Image ID is invalid.');
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === id && item.type === AssetType.Image))
    throw new Error('Image is not in the project.');

  const assetPath = path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));
  const updatedSettings: ProjectImagePolygonSettings = {
    ...settings,
    colorMargin: settings.colorMargin ?? false,
    meshesEnabled: settings.meshesEnabled ?? false,
    offset: settings.offset ?? 0,
    polygons: settings.polygons ?? [],
    transparentPadding: settings.transparentPadding ?? false
  };
  const [sourceStats] = await Promise.all([
    stat(path.join(assetPath, 'source')),
    writeFile(path.join(assetPath, 'polygon-settings'), serializeProjectImagePolygonSettings(updatedSettings)),
    config.markTextureAtlasOutdatedByImage(id)
  ]);
  const imageInfo = await readProjectImageInfo(assetPath);
  return readProjectImageMetadata(sourceStats.size, updatedSettings, imageInfo);
}

const getTextureAtlasAssetPath = (projectPath: string, id: number) =>
  path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0'));

const getSpritesheetsFilePath = (projectPath: string) => path.join(projectPath, 'src', 'spritesheets.json');

export async function loadProjectSpritesheets(projectPath: string): Promise<ProjectSpritesheets> {
  try {
    return JSON.parse(await readFile(getSpritesheetsFilePath(projectPath), 'utf8')) as ProjectSpritesheets;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { characters: {} };
    throw error;
  }
}

export async function saveProjectSpritesheets(projectPath: string, spritesheets: ProjectSpritesheets): Promise<void> {
  for (const [characterName, character] of Object.entries(spritesheets.characters)) {
    if (!isAssetName(characterName)) throw new Error('Character name must be 1 to 32 printable ASCII characters.');
    for (const [skinName, skin] of Object.entries(character.skins)) {
      if (!isAssetName(skinName)) throw new Error('Skin name must be 1 to 32 printable ASCII characters.');
      for (const animationName of Object.keys(skin.animations)) {
        if (!isAssetName(animationName)) throw new Error('Animation name must be 1 to 32 printable ASCII characters.');
      }
    }
  }
  const previous = await loadProjectSpritesheets(projectPath);
  const config = await ProjectConfigProxy.load(projectPath);
  const affected = new Set<number>();
  for (const name of new Set([...Object.keys(previous.characters), ...Object.keys(spritesheets.characters)])) {
    const before = previous.characters[name], after = spritesheets.characters[name];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    for (const character of [before, after]) {
      if (!character) continue;
      for (const skin of Object.values(character.skins))
        for (const clip of Object.values(skin.animations))
          for (const frame of clip.frames) affected.add(frame.spriteId);
    }
  }
  for (const imageId of affected) await config.markTextureAtlasOutdatedByImage(imageId);
  await writeFile(getSpritesheetsFilePath(projectPath), `${JSON.stringify(spritesheets, null, 2)}\n`, 'utf8');
}

export async function loadProjectTextureAtlas(
  projectPath: string,
  id: number
): Promise<{ image: ArrayBuffer; inputImage?: ArrayBuffer; quad: ProjectTextureAtlasQuad }> {
  const config = await ProjectConfigProxy.load(projectPath);
  const atlas = config.content.find((item) => item.id === id && item.type === AssetType.TextureAtlas);
  if (!atlas?.quad) throw new Error('Texture atlas has not been generated.');
  const assetPath = getTextureAtlasAssetPath(projectPath, id);
  const [preview, inputImage, quadFile] = await Promise.all([
    readFile(path.join(assetPath, 'atlas.preview.png')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }),
    readFile(path.join(assetPath, 'atlas.polygon-input.png')).catch(() => undefined),
    readFile(path.join(assetPath, 'quad.json'), 'utf8')
  ]);
  const quad = JSON.parse(quadFile) as ProjectTextureAtlasQuad;
  if (JSON.stringify(quad) !== JSON.stringify(atlas.quad)) throw new Error('Texture atlas metadata is invalid.');
  // Before the PMA migration atlas.png itself was the straight-alpha preview.
  const runtimePath = path.join(assetPath, 'atlas.webp');
  const image = preview ?? await readFile(path.join(assetPath, 'atlas.png'));
  if (!preview || !(await stat(runtimePath).catch(() => null)) ||
      !(await stat(path.join(assetPath, 'atlas.mta')).catch(() => null))) quad.outdated = true;
  return {
    image: image.buffer.slice(image.byteOffset, image.byteOffset + image.byteLength),
    ...(inputImage
      ? { inputImage: inputImage.buffer.slice(inputImage.byteOffset, inputImage.byteOffset + inputImage.byteLength) }
      : {}),
    quad
  };
}

export async function saveProjectTextureAtlas(
  projectPath: string,
  id: number,
  files: ProjectTextureAtlasFiles | ((
    stage: string,
    settings: ReadonlyMap<number, ProjectImagePolygonSettings>,
    runtime: AtlasMetadata
  ) => Promise<void | 'metadata-written' | 'native-validated'>),
  quad: ProjectTextureAtlasQuad,
  inputVersions?: Record<number, string>,
  signal?: AbortSignal,
  alphaCrops?: import('./native-tools').NativeTools['alphaCrops']
): Promise<ProjectContent> {
  const load = async () => {
    const config = await ProjectConfigProxy.load(projectPath);
    if (!config.content.some((item) => item.id === id && item.type === AssetType.TextureAtlas))
      throw new Error('Texture atlas not found.');
    return config;
  };
  const initial = await load();
  const metadata = await prepareAtlasMetadata(
    projectPath, id, initial.content, quad, await loadProjectSpritesheets(projectPath), inputVersions, alphaCrops, signal
  );
  const assetPath = await atlasAssetDirectory(projectPath, id);
  const stage = await mkdtemp(path.join(assetPath, '.atlas-'));
  const outputs = ['atlas.webp', 'atlas.preview.png', 'atlas.mta'];
  const blocks = ['atlas.etc2', 'atlas.dxt5'];
  if (typeof files === 'function') outputs.push(...blocks);
  const obsolete = ['atlas.png', ...(typeof files === 'function' ? [] : blocks), 'atlas.etc2.png', 'atlas.dxt5.png', 'atlas.polygon-input.png', 'atlas.maxrects.svg'];
  const backups: string[] = [];
  const installed: string[] = [];
  try {
    let writer: void | 'metadata-written' | 'native-validated' = undefined;
    if (typeof files === 'function') {
      writer = await files(stage, metadata.imageSettings, metadata.runtime);
    } else {
      await writeFile(path.join(stage, 'atlas.webp'), Buffer.from(files.webp));
      await writeFile(path.join(stage, 'atlas.preview.png'), Buffer.from(files.preview));
    }
    const metadataFile = path.join(stage, 'atlas.mta');
    if (!writer) {
      await writeFile(metadataFile, metadata.encode());
    } else if (writer === 'metadata-written' || process.env.MANTICORE_VERIFY_MTA === '1') {
      // Custom writers and parity runs still use the independent TypeScript oracle.
      if (!(await readFile(metadataFile)).equals(metadata.encode()))
        throw new Error('Native atlas metadata differs from the project format');
    }
    const config = await load();
    await metadata.verify(config.content, await loadProjectSpritesheets(projectPath));
    // Once replacement begins, finish the atomic transaction.
    signal?.throwIfAborted();
    for (const name of [...outputs, 'quad.json', ...obsolete]) {
      try {
        await rename(path.join(assetPath, name), path.join(stage, 'old-' + name));
        backups.push(name);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    for (const name of outputs) {
      await rename(path.join(stage, name), path.join(assetPath, name));
      installed.push(name);
    }
    installed.push('quad.json');
    return await config.setTextureAtlasQuad(id, quad, metadata.keys);
  } catch (error) {
    for (const name of installed) await rm(path.join(assetPath, name), { force: true });
    for (const name of backups) await rename(path.join(stage, 'old-' + name), path.join(assetPath, name));
    throw error;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function renameProject(projectPath: string, name: string): Promise<string> {
  return (await ProjectConfigProxy.load(projectPath)).renameProject(name);
}

export async function renameProjectBundle(projectPath: string, id: number, name: string): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).renameBundle(id, name);
}

export async function createProjectBundle(
  projectPath: string,
  parentId: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).addBundle(name, parentId);
}

export async function moveProjectBundle(projectPath: string, id: number, parentId: number): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).moveBundle(id, parentId);
}

export async function moveProjectContent(projectPath: string, id: number, parentId: number): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).moveContent(id, parentId);
}

export async function duplicateProjectContent(
  projectPath: string,
  ids: readonly number[],
  targetParentId?: number
): Promise<ProjectContent[]> {
  const config = await ProjectConfigProxy.load(projectPath);
  const sourceIds = new Set(ids);
  const selectedContent = config.content.filter(({ id }) => sourceIds.has(id));
  const roots = selectedContent.filter(({ parentId }) => !sourceIds.has(parentId));
  const sourceContent: ProjectContent[] = [];
  const pending = [...roots];
  for (const source of pending) {
    sourceContent.push(source);
    pending.push(...config.content.filter((item) => item.parentId === source.id));
  }
  const sourceAssets = sourceContent.filter(({ type }) => type === AssetType.Image || type === AssetType.Font);
  const copied = await config.duplicateContent(ids, targetParentId, false);
  const copiedAssets = copied.filter(({ type }) => type === AssetType.Image || type === AssetType.Font);
  if (sourceAssets.length !== copiedAssets.length) throw new Error('Could not duplicate asset content.');

  try {
    const results = await Promise.allSettled(
      sourceAssets.map((source, index) =>
        cp(
          path.join(projectPath, 'src', 'assets', String(source.id).padStart(5, '0')),
          path.join(projectPath, 'src', 'assets', String(copiedAssets[index]!.id).padStart(5, '0')),
          { errorOnExist: true, force: false, recursive: true }
        )
      )
    );
    const failedCopy = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failedCopy) throw failedCopy.reason;
    await config.save();
    return copied;
  } catch (error) {
    await Promise.all(
      copiedAssets.map(({ id }) =>
        rm(path.join(projectPath, 'src', 'assets', String(id).padStart(5, '0')), { force: true, recursive: true })
      )
    );
    throw error;
  }
}

export async function createProjectBundleFolder(
  projectPath: string,
  parentId: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).addBundleFolder(name, parentId);
}

export async function createProjectAtlasFolder(
  projectPath: string,
  parentId: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).addAtlasFolder(name, parentId);
}

export async function createProjectTextureAtlas(
  projectPath: string,
  parentId: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).addTextureAtlas(name, parentId);
}

export async function createProjectBitmapFont(
  projectPath: string,
  parentId: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).addBitmapFont(name, parentId);
}

const IMAGE_EXTENSIONS = new Set(['.avif', '.bmp', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp']);
const FONT_EXTENSIONS = new Set(['.eot', '.otf', '.ttf', '.woff', '.woff2']);

export type ImportProjectAsset = { filePath: string; name?: string; polygonSettings?: readonly number[] | Uint8Array };
export type ImportProjectAssetResult = { asset: ProjectContent | null; error: string | null; filePath: string };

type PlannedProjectAsset = {
  assetType: AssetType.Image | AssetType.Font;
  id: number;
  imageSettings: readonly number[] | Uint8Array | undefined;
  name: string;
};

const getUniqueAssetName = (name: string, existingNames: ReadonlySet<string>): string => {
  for (let index = 0; ; ++index) {
    const suffix = index ? ` (${index})` : '';
    const candidate = `${name.slice(0, 32 - suffix.length)}${suffix}`;
    if (!existingNames.has(candidate)) return candidate;
  }
};

export async function importProjectAssets(
  projectPath: string,
  bundleId: number,
  assets: readonly ImportProjectAsset[],
  onResult: (result: ImportProjectAssetResult) => void = () => undefined,
  importImages?: typeof materializeImportAssetFiles,
  inspectFonts?: import('./native-tools').NativeTools['inspectFonts']
): Promise<ImportProjectAssetResult[]> {
  const config = await ProjectConfigProxy.load(projectPath);
  if (!config.content.some((item) => item.id === bundleId && item.type === AssetType.Bundle))
    throw new Error('Bundle not found.');

  const existingNames = new Set(config.content.filter((item) => item.parentId === bundleId).map((item) => item.name));
  const plans = new Map<number, PlannedProjectAsset>();
  const planErrors = new Map<number, string>();
  let nextContentId = config.content.reduce((max, item) => Math.max(max, item.id), 0) + 1;

  // Reserve all names and IDs before creating files, so the file phase is only
  // responsible for materializing an already-determined import plan.
  assets.forEach(({ filePath, name: requestedName, polygonSettings }, index) => {
    try {
      const extension = path.extname(filePath).toLocaleLowerCase();
      const isImage = IMAGE_EXTENSIONS.has(extension);
      const assetType = isImage ? AssetType.Image : FONT_EXTENSIONS.has(extension) ? AssetType.Font : null;
      const fileName = path.basename(filePath);
      if (!assetType || !fileName) throw new Error('Asset type is not supported.');
      const assetName = requestedName === undefined ? fileName.slice(0, -extension.length) : requestedName;
      if (!isAssetName(assetName)) throw new Error('Asset name must be 1 to 32 printable ASCII characters.');
      const imageSettings = isImage ? polygonSettings : undefined;
      if (
        isImage &&
        (!imageSettings || !imageSettings.every((item) => Number.isInteger(item) && item >= 0 && item <= 0xff))
      )
        throw new Error('Image polygon settings are missing or invalid.');
      if (imageSettings) deserializeProjectImagePolygonSettings(new Uint8Array(imageSettings));
      if (!isU32(nextContentId)) throw new Error('The maximum number of assets has been reached.');

      const name = getUniqueAssetName(assetName, existingNames);
      existingNames.add(name);
      plans.set(index, { assetType, id: nextContentId++, imageSettings, name });
    } catch (error) {
      planErrors.set(index, error instanceof Error ? error.message : 'Import failed.');
    }
  });

  const tasks = Array.from(plans, ([index, plan]) => ({
    assetPath: path.join(projectPath, 'src', 'assets', String(plan.id).padStart(5, '0')),
    assetType: plan.assetType,
    filePath: assets[index].filePath,
    imageSettings: plan.imageSettings,
    index
  }));
  const fonts = tasks.filter((task) => task.assetType === AssetType.Font);
  const remaining = tasks.filter((task) => task.assetType === AssetType.Image ? !importImages : !inspectFonts);
  const fileErrors = new Map<number, string>();
  if (inspectFonts && fonts.length) {
    const results = await inspectFonts(fonts);
    for (const [i, bytes] of results.entries()) {
      if (!bytes.length) remaining.push(fonts[i]);
      else if (bytes.length !== 1 || bytes[0] !== 1) fileErrors.set(fonts[i].index, new TextDecoder().decode(bytes));
    }
  }
  for (const [index, error] of await materializeImportAssetFiles(remaining)) fileErrors.set(index, error);
  if (importImages) {
    const images = tasks.filter((task) => task.assetType === AssetType.Image);
    for (const [index, error] of await importImages(images)) fileErrors.set(index, error);
  }

  const results: ImportProjectAssetResult[] = [];
  for (const [index, { filePath }] of assets.entries()) {
    const plan = plans.get(index);
    if (!plan) {
      const result = { asset: null, error: planErrors.get(index) ?? 'Import failed.', filePath };
      results.push(result);
      onResult(result);
      continue;
    }

    const fileError = fileErrors.get(index);
    if (fileError) {
      // Only the builder knows whether it created the destination directory.
      const result = { asset: null, error: fileError, filePath };
      results.push(result);
      onResult(result);
      continue;
    }
    try {
      const asset = await config.addAsset(plan.name, bundleId, plan.assetType, plan.id);
      const result = { asset, error: null, filePath };
      results.push(result);
      onResult(result);
    } catch (error) {
      await rm(path.join(projectPath, 'src', 'assets', String(plan.id).padStart(5, '0')), {
        force: true,
        recursive: true
      });
      const result = {
        asset: null,
        error: error instanceof Error ? error.message || 'Import failed.' : 'Import failed.',
        filePath
      };
      results.push(result);
      onResult(result);
    }
  }

  return results;
}

export async function deleteProjectContent(projectPath: string, ids: readonly number[]): Promise<number[]> {
  const config = await ProjectConfigProxy.load(projectPath);
  const deletedIds = new Set(ids);
  const targets = config.content.filter((item) => deletedIds.has(item.id));
  if (
    !targets.length ||
    targets.length !== deletedIds.size ||
    targets.some(
      (item) => item.type === AssetType.Project || (item.type === AssetType.ProjectFolder && item.parentId === 0)
    )
  ) {
    throw new Error('Content not found.');
  }

  // Keep collecting so child ordering in the manifest does not affect the
  // recursively deleted subtree.
  for (let previousSize = 0; previousSize !== deletedIds.size; previousSize = deletedIds.size) {
    config.content.forEach((item) => {
      if (deletedIds.has(item.parentId)) deletedIds.add(item.id);
    });
  }

  const assetPaths = config.content
    .filter(
      (item) =>
        deletedIds.has(item.id) &&
        (item.type === AssetType.Image ||
          item.type === AssetType.Font ||
          item.type === AssetType.TextureAtlas ||
          item.type === AssetType.BitmapFont)
    )
    .map((item) => path.join(projectPath, 'src', 'assets', String(item.id).padStart(5, '0')));
  for (const item of config.content) {
    if (item.type === AssetType.Image && deletedIds.has(item.id)) await config.markTextureAtlasOutdatedByImage(item.id);
  }
  await deleteImportAssetFiles(assetPaths);
  await config.deleteContent(deletedIds);

  return [...deletedIds];
}

export async function renameProjectBundleFolder(
  projectPath: string,
  id: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).renameBundleFolder(id, name);
}

export async function renameProjectAtlasFolder(projectPath: string, id: number, name: string): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).renameAtlasFolder(id, name);
}

export async function renameProjectTextureAtlas(
  projectPath: string,
  id: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).renameTextureAtlas(id, name);
}

export async function renameProjectBitmapFont(projectPath: string, id: number, name: string): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).renameBitmapFont(id, name);
}

export async function createProjectFolder(
  projectPath: string,
  parentId: number,
  name: string
): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).addFolder(name, parentId);
}

export async function renameProjectFolder(projectPath: string, id: number, name: string): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).renameFolder(id, name);
}

export async function moveProjectFolder(projectPath: string, id: number, parentId: number): Promise<ProjectContent> {
  return (await ProjectConfigProxy.load(projectPath)).moveFolder(id, parentId);
}

import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { createCanvas, loadImage } from '@napi-rs/canvas';

import { AssetType } from '../asset-type';
import {
  deserializeProjectImagePolygonSettings,
  getAlphaCrop,
  type ProjectImageCrop,
  type ProjectImagePolygonSettings
} from '../image-polygon-settings';
import type { ProjectContent, ProjectSpritesheets, ProjectTextureAtlasQuad } from '../types';
import { check } from './binary';
import { atlasOwners, buildCharacters, buildSprite } from './build';
import { encodeAtlasMetadata, type RuntimeSprite } from './metadata';

async function alphaBounds(directory: string, settings: ProjectImagePolygonSettings) {
  if (!settings.polygonsApplied || settings.slice9) return settings.crop;
  if (settings.alphaCrop) return settings.alphaCrop;
  // Older projects only persisted the polygon crop.
  const image = await loadImage(await readFile(path.join(directory, 'source')));
  const { width, height } = settings.source;
  const ctx = createCanvas(width, height).getContext('2d');
  ctx.drawImage(image, 0, 0, width, height);
  return getAlphaCrop(ctx.getImageData(0, 0, width, height), settings.alphaThreshold);
}

export async function prepareAtlasMetadata(
  projectPath: string,
  id: number,
  content: ProjectContent[],
  quad: ProjectTextureAtlasQuad,
  sheets: ProjectSpritesheets,
  inputVersions?: Record<number, string>
) {
  const atlas = content.find((item) => item.id === id && item.type === AssetType.TextureAtlas);
  check(atlas && quad.width === quad.height, 'Texture atlas layout is invalid.');
  const owners = atlasOwners(content);
  const images = content.filter((item) => owners.get(item.id) === id);
  const groups = new Map<number, typeof quad.items>();
  for (const item of quad.items) {
    check(owners.get(item.id) === id, 'Texture atlas layout is invalid.');
    const group = groups.get(item.id) ?? [];
    group.push(item);
    groups.set(item.id, group);
  }
  check(groups.size === images.length, 'Texture atlas layout is invalid.');
  const imageSettings = new Map<number, ProjectImagePolygonSettings>();
  const boxes = new Map<number, ProjectImageCrop>();
  const sprites: RuntimeSprite[] = [];
  const files = new Map<string, number>();
  const version = async (file: string) =>
    stat(file)
      .then((s) => s.mtimeMs)
      .catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return -1;
        throw e;
      });
  const names = new Map<string, number>();
  for (const image of images) {
    const dir = path.join(projectPath, 'src', 'assets', String(image.id).padStart(5, '0'));
    const polygonPath = path.join(dir, 'polygon-settings'),
      infoPath = path.join(dir, 'image-info.json');
    const sourcePath = path.join(dir, 'source');
    for (const file of [polygonPath, infoPath, sourcePath]) files.set(file, await version(file));
    if (inputVersions) {
      check(
        inputVersions[image.id] === `${files.get(sourcePath)}/${files.get(polygonPath)}`,
        `Image ${image.id} changed while packing the atlas`
      );
    }
    const settings = deserializeProjectImagePolygonSettings(await readFile(polygonPath));
    imageSettings.set(image.id, settings);
    const box = await alphaBounds(dir, settings);
    boxes.set(image.id, box);
    const info = files.get(infoPath) === -1 ? undefined : JSON.parse(await readFile(infoPath, 'utf8'));
    const name = info?.internal === false ? image.name : undefined;
    if (name !== undefined) {
      check(!names.has(name), `Duplicate public sprite "${name}" in images ${names.get(name)} and ${image.id}`);
      names.set(name, image.id);
    }
    sprites.push(buildSprite(image.id, name, settings, box, groups.get(image.id)!));
  }
  const { characters, keys } = buildCharacters(atlas, owners, sheets, boxes);
  const runtime = { size: quad.width, sprites, characters };
  const binary = encodeAtlasMetadata(runtime);
  const verify = async (current: ProjectContent[], latest: ProjectSpritesheets) => {
    const message = 'Atlas inputs changed during generation';
    check(
      JSON.stringify(content) === JSON.stringify(current) && JSON.stringify(sheets) === JSON.stringify(latest),
      message
    );
    for (const [file, mtime] of files) check((await version(file)) === mtime, message);
  };
  return { binary, keys, verify, imageSettings, runtime };
}

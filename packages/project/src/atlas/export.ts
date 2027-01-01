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
import type { NativeTools } from '../native-tools';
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
  inputVersions?: Record<number, string>,
  alphaCrops?: NativeTools['alphaCrops'],
  signal?: AbortSignal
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
  // Bound open files and keep ordering stable for sprite IDs and duplicate-name diagnostics.
  const batchSize = 8;
  for (let start = 0; start < images.length; start += batchSize) {
    signal?.throwIfAborted();
    const records = await Promise.all(
      images.slice(start, start + batchSize).map(async (image) => {
        const dir = path.join(projectPath, 'src', 'assets', String(image.id).padStart(5, '0'));
        const polygonPath = path.join(dir, 'polygon-settings');
        const infoPath = path.join(dir, 'image-info.json');
        const sourcePath = path.join(dir, 'source');
        const [polygon, info, source] = await Promise.all([polygonPath, infoPath, sourcePath].map(version));
        files.set(polygonPath, polygon);
        files.set(infoPath, info);
        files.set(sourcePath, source);
        if (inputVersions) {
          check(
            inputVersions[image.id] === `${source}/${polygon}`,
            `Image ${image.id} changed while packing the atlas`
          );
        }
        const [bytes, json] = await Promise.all([
          readFile(polygonPath),
          info === -1 ? undefined : readFile(infoPath, 'utf8')
        ]);
        const settings = deserializeProjectImagePolygonSettings(bytes);
        const name = json !== undefined && JSON.parse(json)?.internal === false ? image.name : undefined;
        return { image, dir, sourcePath, settings, name };
      })
    );
    const legacy = records.filter(({ settings: s }) => s.polygonsApplied && !s.slice9 && !s.alphaCrop);
    if (alphaCrops && legacy.length) {
      const crops = await alphaCrops(
        legacy.map(({ sourcePath, settings }) => ({
          format: settings.source.format,
          width: settings.source.width,
          height: settings.source.height,
          path: sourcePath,
          threshold: settings.alphaThreshold
        })),
        signal
      );
      for (const [index, crop] of crops.entries()) if (crop) legacy[index].settings.alphaCrop = crop;
    }
    for (const { image, dir, settings, name } of records) {
      const box = await alphaBounds(dir, settings);
      imageSettings.set(image.id, settings);
      boxes.set(image.id, box);
      if (name !== undefined) {
        check(!names.has(name), `Duplicate public sprite "${name}" in images ${names.get(name)} and ${image.id}`);
        names.set(name, image.id);
      }
      sprites.push(buildSprite(image.id, name, settings, box, groups.get(image.id)!));
    }
  }
  const { characters, keys } = buildCharacters(atlas, owners, sheets, boxes);
  const runtime = { size: quad.width, sprites, characters };
  const verify = async (current: ProjectContent[], latest: ProjectSpritesheets) => {
    const message = 'Atlas inputs changed during generation';
    check(
      JSON.stringify(content) === JSON.stringify(current) && JSON.stringify(sheets) === JSON.stringify(latest),
      message
    );
    const entries = [...files];
    for (let start = 0; start < entries.length; start += batchSize * 3) {
      signal?.throwIfAborted();
      const batch = entries.slice(start, start + batchSize * 3);
      const versions = await Promise.all(batch.map(([file]) => version(file)));
      check(
        batch.every(([, mtime], index) => versions[index] === mtime),
        message
      );
    }
  };
  return { encode: () => encodeAtlasMetadata(runtime), keys, verify, imageSettings, runtime };
}

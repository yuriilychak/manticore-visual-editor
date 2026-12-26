import type { ProjectContent } from '@manticore/project/types';

import { AssetType } from '../../../../../../../../types';

import type { CharacterData, Characters, SpriteCategory } from './types';

const previewUrlCache = new Map<string, Promise<string>>();

export const DEFAULT_SKIN = 'Default';
export const DEFAULT_ANIMATION = 'Default';

export const getAtlasImages = (
  atlasId: number,
  childrenIdsByParentId: Readonly<Record<number, readonly number[]>>,
  contentById: Readonly<Record<number, ProjectContent>>
) => {
  const imageIds: number[] = [];
  const pending = [atlasId];

  while (pending.length) {
    for (const childId of childrenIdsByParentId[pending.pop()!] ?? []) {
      const child = contentById[childId];
      if (child?.type === AssetType.Image) imageIds.push(childId);
      else if (child) pending.push(childId);
    }
  }

  return imageIds
    .map((id) => contentById[id])
    .filter((content): content is ProjectContent => content?.type === AssetType.Image);
};

export const getInitialSpriteCategories = (characters: Characters): Record<SpriteCategory, string | null> => {
  const character = Object.keys(characters)[0];
  if (!character) return { animation: null, character: null, skin: null };
  const skin = Object.keys(characters[character]!.skins)[0];
  const animation = skin ? Object.keys(characters[character]!.skins[skin]!.animations)[0] : undefined;
  return { animation: animation ?? null, character, skin: skin ?? null };
};

export const getNextId = (characters: Characters) =>
  Object.values(characters).reduce((maximum, character) => {
    let nextMaximum = Math.max(maximum, character.id);
    for (const skin of Object.values(character.skins)) {
      nextMaximum = Math.max(nextMaximum, skin.id);
      for (const animation of Object.values(skin.animations)) {
        nextMaximum = Math.max(nextMaximum, animation.id, ...animation.frames.map((frame) => frame.id));
      }
    }
    return nextMaximum;
  }, 0) + 1;

export const createCharacter = (id: number): CharacterData => ({
  height: 0,
  id,
  skins: {
    [DEFAULT_SKIN]: {
      animations: { [DEFAULT_ANIMATION]: { fps: 30, frames: [], id: id + 2, offsetX: 0, offsetY: 0 } },
      id: id + 1
    }
  },
  width: 0
});

export const loadPreviewUrl = (projectPath: string, id: number) => {
  const key = `${projectPath}:${id}`;
  const cachedUrl = previewUrlCache.get(key);
  if (cachedUrl) return cachedUrl;
  if (!window.manticore?.loadImageSource) return Promise.reject(new Error('Image preview is unavailable.'));

  const previewUrl = window.manticore
    .loadImageSource(projectPath, id)
    .then((source) => URL.createObjectURL(new Blob([source])))
    .catch((error: unknown) => {
      previewUrlCache.delete(key);
      throw error;
    });
  previewUrlCache.set(key, previewUrl);
  return previewUrl;
};

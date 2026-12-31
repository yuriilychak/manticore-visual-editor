export type ProjectImageSpriteSizeMode = 'real' | 'cropped' | 'mesh' | 'custom';

export type ProjectImageSpriteSize = {
  height?: number;
  mode: ProjectImageSpriteSizeMode;
  offsetX?: number;
  offsetY?: number;
  width?: number;
};

export type ProjectImageInfo = {
  internal?: boolean;
  spriteSize: ProjectImageSpriteSize;
};

export const DEFAULT_PROJECT_IMAGE_INFO: ProjectImageInfo = {
  spriteSize: { mode: 'cropped' }
};

export const validateProjectImageInfo = (info: ProjectImageInfo) => {
  if (info.internal !== undefined && typeof info.internal !== 'boolean') throw new Error('Invalid image visibility.');
  const { spriteSize } = info;
  if (!spriteSize || !['real', 'cropped', 'mesh', 'custom'].includes(spriteSize.mode))
    throw new Error('Image sprite size mode is invalid.');
  for (const value of [spriteSize.width, spriteSize.height]) {
    if (value !== undefined && (!Number.isInteger(value) || value < 1))
      throw new Error('Image sprite size is invalid.');
  }
  for (const value of [spriteSize.offsetX, spriteSize.offsetY]) {
    if (value !== undefined && !Number.isInteger(value)) throw new Error('Image sprite size is invalid.');
  }
  if (
    spriteSize.mode !== 'custom' &&
    [spriteSize.width, spriteSize.height, spriteSize.offsetX, spriteSize.offsetY].some((value) => value !== undefined)
  )
    throw new Error('Image sprite size is invalid.');
};

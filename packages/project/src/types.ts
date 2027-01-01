import { AssetType } from './asset-type';

export { AssetType } from './asset-type';

export type ProjectContentType = Exclude<AssetType, AssetType.None>;

export type SpriteCrop = { id: number; x: number; y: number; width: number; height: number };
export type DecodeSpriteCrop = (crop: SpriteCrop) => Promise<Uint8Array>;

export type AtlasAlgorithm = 'auto' | 'maxrects' | 'polygon';
export type AtlasImage = {
  id: number;
  width: number;
  height: number;
  /** Polygon coordinates are relative to this source origin after cropping. */
  originX?: number;
  originY?: number;
  polygons?: readonly (readonly number[])[];
};
export type AtlasLayout = Omit<ProjectTextureAtlasQuad, 'outdated'>;

/** A polygon placement: local coordinates are relative to its source sprite, x/y are atlas coordinates. */
export type ProjectTextureAtlasQuadItem = {
  id: number;
  localX?: number;
  localY?: number;
  polygonIndex?: number;
  rotated: boolean;
  rotation?: number;
  x: number;
  y: number;
};
export type ProjectTextureAtlasQuad = {
  height: number;
  items: ProjectTextureAtlasQuadItem[];
  outdated: boolean;
  width: number;
};
export type ProjectTextureAtlasFiles = {
  /** Runtime WebP containing premultiplied RGBA. Decode without applying alpha again. */
  webp: ArrayBuffer;
  /** Conventional straight-alpha PNG for editor display. */
  preview: ArrayBuffer;
};

export type ProjectSpritesheetFrame = { id: number; offsetX: number; offsetY: number; spriteId: number };
export type ProjectSpritesheetAnimation = {
  fps: number;
  frames: ProjectSpritesheetFrame[];
  id: number;
  offsetX: number;
  offsetY: number;
};
export type ProjectSpritesheetSkin = { animations: Record<string, ProjectSpritesheetAnimation>; id: number };
export type ProjectSpritesheetCharacter = {
  height: number;
  id: number;
  skins: Record<string, ProjectSpritesheetSkin>;
  width: number;
};
export type ProjectSpritesheets = { characters: Record<string, ProjectSpritesheetCharacter> };

export type ProjectInfo = {
  content?: ProjectContent[];
  name: string;
  path: string;
  version?: number;
};

export type ProjectContent = {
  /** Present only in legacy manifests; asset data now lives beside its source. */
  data?: null;
  id: number;
  name: string;
  parentId: number;
  quad?: ProjectTextureAtlasQuad;
  spritesheetKeys?: Record<string, number>;
  type: ProjectContentType;
  version: number;
};

export type ProjectConfig = {
  content: ProjectContent[];
  name: string;
  version: number;
};

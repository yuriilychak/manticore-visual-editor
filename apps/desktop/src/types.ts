import { AssetType, type ProjectInfo } from '@manticore/project/types';

export { AssetType };
export type { ProjectInfo };

export const ASSET_TYPE_LOCALE_KEY: Record<Exclude<AssetType, AssetType.None>, string> = {
  [AssetType.Project]: 'project',
  [AssetType.ProjectFolder]: 'folder',
  [AssetType.Bundle]: 'bundle',
  [AssetType.BundleFolder]: 'bundleFolder',
  [AssetType.AtlasFolder]: 'bundleFolder',
  [AssetType.Font]: 'font',
  [AssetType.Image]: 'image',
  [AssetType.TextureAtlas]: 'textureAtlas',
  [AssetType.BitmapFont]: 'bitmapFont'
};

export type ProjectActionHandler = (
  action: string,
  assetType: AssetType,
  id: number,
  data?: unknown
) => void | Promise<void>;

export type ReducerAction<T extends string, P = never> = {
  payload?: P;
  type: T;
};

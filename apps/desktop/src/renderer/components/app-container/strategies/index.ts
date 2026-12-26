import { AssetType } from '../../../../types';

import { BitmapFontStrategy } from './bitmap-font-strategy';
import { BundleStrategy } from './bundle-strategy';
import { FontStrategy } from './font-strategy';
import { ImageStrategy } from './image-strategy';
import { ProjectFolderStrategy } from './project-folder-strategy';
import { ProjectStrategy } from './project-strategy';
import { TextureAtlasStrategy } from './texture-atlas-strategy';
import type { ContentStrategy } from './types';

export const CONTENT_STRATEGIES: ReadonlyMap<AssetType, ContentStrategy> = new Map<AssetType, ContentStrategy>([
  [AssetType.Bundle, new BundleStrategy()],
  [AssetType.Image, new ImageStrategy()],
  [AssetType.Font, new FontStrategy()],
  [AssetType.Project, new ProjectStrategy()],
  [AssetType.Folder, new ProjectFolderStrategy()],
  [AssetType.TextureAtlas, new TextureAtlasStrategy()],
  [AssetType.BitmapFont, new BitmapFontStrategy()]
]);

export type { ContentStrategy, ContentStrategyResult, OpenNewContentData, OpenNewContentResult } from './types';

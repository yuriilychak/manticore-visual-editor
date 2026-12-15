import { AssetType } from '../../../../types';

import { BitmapFontStrategy } from './BitmapFontStrategy';
import { BundleStrategy } from './BundleStrategy';
import { FontStrategy } from './FontStrategy';
import { ImageStrategy } from './ImageStrategy';
import { ProjectFolderStrategy } from './ProjectFolderStrategy';
import { ProjectStrategy } from './ProjectStrategy';
import { TextureAtlasStrategy } from './TextureAtlasStrategy';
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

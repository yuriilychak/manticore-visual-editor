import type { ProjectContent } from '@manticore/project/types';

import type { AssetType } from '../../../../types';

import { ContentAction, type ImportAssetResult, OpenImportAssets, OpenNewContent } from '../common';
import type { NotificationError } from '../constants';
import type { NotificationData } from '../types';
import type { NewContentStrategy } from '../types';

export type OpenNewContentData = OpenNewContent<
  AssetType.Bundle | AssetType.BundleFolder | AssetType.AtlasFolder | AssetType.ProjectFolder | AssetType.TextureAtlas | AssetType.BitmapFont,
  { parentId: number }
>;

export type OpenNewContentResult = ContentAction<'open-new-content', OpenNewContentData>;
export type OpenImportAssetsResult = ContentAction<'open-import-assets', OpenImportAssets>;
export type ImportAssetsCompletedResult = ContentAction<'import-assets-completed', readonly ImportAssetResult[]>;
export type DeleteCompletedResult = ContentAction<
  'delete-completed',
  { deletedIds?: readonly number[]; error?: NotificationError }
>;
export type ContentUpdatedResult = ContentAction<'content-updated', ProjectContent>;
export type ProjectRenamedResult = ContentAction<'project-renamed', string>;

export type ContentStrategyResult =
  | ContentUpdatedResult
  | DeleteCompletedResult
  | ImportAssetsCompletedResult
  | OpenImportAssetsResult
  | OpenNewContentResult
  | ProjectRenamedResult
  | ContentAction<'show-notification', { notification: NotificationData }>;

export interface WorkingScreenActionStrategy {
  handle: (
    contentAction: ContentAction,
    projectPath: string
  ) => void | ContentStrategyResult | Promise<void | ContentStrategyResult | undefined>;
}

export interface ContentStrategy extends NewContentStrategy, WorkingScreenActionStrategy {}

export type ContentStrategyAssetType =
  | AssetType.Bundle
  | AssetType.BundleFolder
  | AssetType.AtlasFolder
  | AssetType.Image
  | AssetType.Font
  | AssetType.Project
  | AssetType.ProjectFolder
  | AssetType.TextureAtlas
  | AssetType.BitmapFont;

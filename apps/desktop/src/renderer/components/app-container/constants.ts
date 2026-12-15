import type { ProjectContent } from '@manticore/project/types';

import type { SvgIconComponent } from '@mui/icons-material';
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolder';
import FolderIcon from '@mui/icons-material/Folder';
import FontDownloadIcon from '@mui/icons-material/FontDownload';
import ImageIcon from '@mui/icons-material/Image';
import WorkIcon from '@mui/icons-material/Work';

import { AssetType } from '../../../types';

import { ADD_FOLDER_SHORTCUT } from '../../keyboard-shortcuts';
import type { ApplicationAction, WindowControls } from '../../types';

import { AtlasAddIcon, AtlasIcon, BitmapFontAddIcon, BitmapFontIcon, BundleAddIcon, BundleIcon, ImportIcon } from '../custom-icons';

import type { DeleteContentDialogData } from './dialogs/delete-content-dialog';
import type { ImportAssetsDialogData } from './dialogs/import-assets-dialog';
import { notifyUnavailableDesktopApi } from './helpers';
import type { ModalType } from './modal-types';
import { type ActionButtonConfig, ProjectContentDragType } from './types';

export enum NotificationError {
  None = 0,
  ContentConfiguration,
  DeleteContent,
  ContentTypeUnavailable,
  ImportAssets,
  MoveBundle,
  MoveFolder,
  OpenProject,
  RenameBundle,
  RenameBundleFolder,
  RenameFolder,
  RenameProject,
  RenameTextureAtlas,
  RenameBitmapFont,
  RestoreProject
}

export const SELECTED_ACTION_IDS_BY_LANGUAGE: Readonly<Record<string, readonly ApplicationAction[]>> = {
  en: ['set-language-en'],
  es: ['set-language-es']
};

export const WORKING_SCREEN_REDUCER_ACTIONS = new Set([
  'content-created',
  'project-opened',
  'select',
  'selection-cleared',
  'selection-updated',
  'copy-selection',
  'open-delete-modal',
  'close-modal',
  'expanded-item-toggled'
]);

export const DEFAULT_DELETE_CONTENT: DeleteContentDialogData = {
  isOpen: false,
  items: [],
  type: 'delete-content'
};

export enum ProjectItemId {
  Empty = -1,
  Project = 0,
  RootFolder = 1
}

export const FOLDER_TYPES = new Set([AssetType.Folder]);

export const getDefaultImportAssetsDialog = (bundles: readonly ProjectContent[]): ImportAssetsDialogData => ({
  bundleId: ProjectItemId.Empty,
  errors: [],
  isOpen: false,
  bundles,
  type: 'import-asset'
});

export const LAST_INDEX = -1;
export const MODAL_TYPES: readonly ModalType[] = ['new-content', 'import-asset', 'delete-content'];

type ProjectItemConfig = {
  actions?: ActionButtonConfig[];
  dragType?: string;
  dropTargets?: Record<string, AssetType>;
  expandable?: boolean;
  icon: SvgIconComponent;
};

const ADD_CONTENT_ACTIONS: ActionButtonConfig[] = [
  {
    action: 'add-folder',
    shortcut: ADD_FOLDER_SHORTCUT,
    tooltipLocale: 'folder.add',
    Icon: CreateNewFolderIcon
  },
  { action: 'add-bundle', tooltipLocale: 'bundle.add', Icon: BundleAddIcon }
];

const ROOT_CONTENT_ACTIONS: ActionButtonConfig[] = [
  ...ADD_CONTENT_ACTIONS,
  { action: 'import', tooltipLocale: 'common.import', Icon: ImportIcon }
];

const BUNDLE_CONTENT_ACTIONS: ActionButtonConfig[] = [
  {
    action: 'add-folder',
    shortcut: ADD_FOLDER_SHORTCUT,
    tooltipLocale: 'bundleFolder.add',
    Icon: CreateNewFolderIcon
  },
  { action: 'add-atlas', tooltipLocale: 'textureAtlas.add', Icon: AtlasAddIcon },
  { action: 'add-bitmap-font', tooltipLocale: 'bitmapFont.add', Icon: BitmapFontAddIcon },
  { action: 'import', tooltipLocale: 'common.import', Icon: ImportIcon }
];

const BUNDLE_FOLDER_CONTENT_ACTIONS: ActionButtonConfig[] = [
  {
    action: 'add-folder',
    shortcut: ADD_FOLDER_SHORTCUT,
    tooltipLocale: 'bundleFolder.add',
    Icon: CreateNewFolderIcon
  },
  { action: 'add-atlas', tooltipLocale: 'textureAtlas.add', Icon: AtlasAddIcon },
  { action: 'add-bitmap-font', tooltipLocale: 'bitmapFont.add', Icon: BitmapFontAddIcon }
];

const FOLDER_AND_BUNDLE_DROP_TARGETS = {
  [ProjectContentDragType.ProjectFolder]: AssetType.ProjectFolder,
  [ProjectContentDragType.ProjectBundle]: AssetType.Bundle
};

const BUNDLE_CONTENT_DROP_TARGETS = {
  [ProjectContentDragType.ProjectFolder]: AssetType.Folder,
  [ProjectContentDragType.BundleFolder]: AssetType.BundleFolder,
  [ProjectContentDragType.AtlasFolder]: AssetType.AtlasFolder,
  [ProjectContentDragType.Image]: AssetType.Image,
  [ProjectContentDragType.Font]: AssetType.Font,
  [ProjectContentDragType.ProjectBundle]: AssetType.Bundle,
  [ProjectContentDragType.TextureAtlas]: AssetType.TextureAtlas,
  [ProjectContentDragType.BitmapFont]: AssetType.BitmapFont
};

const ATLAS_DROP_TARGETS = {
  [ProjectContentDragType.ProjectFolder]: AssetType.Folder,
  [ProjectContentDragType.BundleFolder]: AssetType.BundleFolder,
  [ProjectContentDragType.AtlasFolder]: AssetType.AtlasFolder,
  [ProjectContentDragType.Image]: AssetType.Image
};

const ATLAS_FOLDER_DROP_TARGETS = {
  [ProjectContentDragType.ProjectFolder]: AssetType.Folder,
  [ProjectContentDragType.BundleFolder]: AssetType.BundleFolder,
  [ProjectContentDragType.AtlasFolder]: AssetType.AtlasFolder,
  [ProjectContentDragType.Image]: AssetType.Image
};

const BITMAP_FONT_DROP_TARGETS = {
  [ProjectContentDragType.Font]: AssetType.Font
};

export const PROJECT_ITEM_CONFIG: Record<Exclude<AssetType, AssetType.None>, ProjectItemConfig> = {
  [AssetType.Project]: {
    actions: ROOT_CONTENT_ACTIONS,
    dropTargets: FOLDER_AND_BUNDLE_DROP_TARGETS,
    icon: WorkIcon
  },
  [AssetType.ProjectFolder]: {
    actions: ADD_CONTENT_ACTIONS,
    dragType: ProjectContentDragType.ProjectFolder,
    // A unified folder may be in the project tree, a bundle, or an atlas.
    // The project layer validates the destination hierarchy on drop.
    dropTargets: BUNDLE_CONTENT_DROP_TARGETS,
    expandable: true,
    icon: FolderIcon
  },
  [AssetType.Bundle]: {
    actions: BUNDLE_CONTENT_ACTIONS,
    dragType: ProjectContentDragType.ProjectBundle,
    dropTargets: BUNDLE_CONTENT_DROP_TARGETS,
    expandable: true,
    icon: BundleIcon
  },
  [AssetType.BundleFolder]: {
    actions: BUNDLE_FOLDER_CONTENT_ACTIONS,
    dragType: ProjectContentDragType.BundleFolder,
    dropTargets: BUNDLE_CONTENT_DROP_TARGETS,
    expandable: true,
    icon: FolderIcon
  },
  [AssetType.AtlasFolder]: {
    actions: [
      {
        action: 'add-folder',
        shortcut: ADD_FOLDER_SHORTCUT,
        tooltipLocale: 'bundleFolder.add',
        Icon: CreateNewFolderIcon
      }
    ],
    dragType: ProjectContentDragType.AtlasFolder,
    dropTargets: ATLAS_FOLDER_DROP_TARGETS,
    expandable: true,
    icon: FolderIcon
  },
  [AssetType.Font]: { dragType: ProjectContentDragType.Font, icon: FontDownloadIcon },
  [AssetType.Image]: { dragType: ProjectContentDragType.Image, icon: ImageIcon },
  [AssetType.TextureAtlas]: {
    actions: [
      {
        action: 'add-folder',
        shortcut: ADD_FOLDER_SHORTCUT,
        tooltipLocale: 'bundleFolder.add',
        Icon: CreateNewFolderIcon
      }
    ],
    dragType: ProjectContentDragType.TextureAtlas,
    dropTargets: ATLAS_DROP_TARGETS,
    expandable: true,
    icon: AtlasIcon
  },
  [AssetType.BitmapFont]: {
    dragType: ProjectContentDragType.BitmapFont,
    dropTargets: BITMAP_FONT_DROP_TARGETS,
    expandable: true,
    icon: BitmapFontIcon
  }
};

export const getProjectItemConfig = (
  item: ProjectContent,
  contentById: Readonly<Record<number, ProjectContent>>
): ProjectItemConfig => {
  const config = PROJECT_ITEM_CONFIG[item.type];
  if (item.type !== AssetType.Folder) return config;
  for (let parentId = item.parentId; parentId !== 0;) {
    const parent = contentById[parentId];
    if (!parent) break;
    if (parent.type === AssetType.TextureAtlas)
      return { ...config, actions: PROJECT_ITEM_CONFIG[AssetType.TextureAtlas].actions, dropTargets: ATLAS_FOLDER_DROP_TARGETS };
    if (parent.type === AssetType.Bundle)
      return { ...config, actions: BUNDLE_FOLDER_CONTENT_ACTIONS, dropTargets: BUNDLE_CONTENT_DROP_TARGETS };
    parentId = parent.parentId;
  }
  return { ...config, dropTargets: FOLDER_AND_BUNDLE_DROP_TARGETS };
};

export const NOTIFICATION_LOCALE_KEYS: Readonly<Record<NotificationError, string>> = {
  [NotificationError.None]: '',
  [NotificationError.ContentConfiguration]: 'common.contentConfigurationError',
  [NotificationError.DeleteContent]: 'common.deleteContentError',
  [NotificationError.ContentTypeUnavailable]: 'common.contentTypeUnavailable',
  [NotificationError.ImportAssets]: 'common.importAssetsError',
  [NotificationError.MoveBundle]: 'common.moveBundleError',
  [NotificationError.MoveFolder]: 'common.moveFolderError',
  [NotificationError.OpenProject]: 'common.openProjectError',
  [NotificationError.RenameBundle]: 'common.renameBundleError',
  [NotificationError.RenameBundleFolder]: 'common.renameBundleFolderError',
  [NotificationError.RenameFolder]: 'common.renameFolderError',
  [NotificationError.RenameProject]: 'common.renameProjectError',
  [NotificationError.RenameTextureAtlas]: 'common.renameTextureAtlasError',
  [NotificationError.RenameBitmapFont]: 'common.renameBitmapFontError',
  [NotificationError.RestoreProject]: 'common.restoreProjectError'
};

export const UNAVAILABLE_WINDOW_CONTROLS: WindowControls = {
  close: async () => notifyUnavailableDesktopApi(),
  isMaximized: async () => false,
  minimize: async () => notifyUnavailableDesktopApi(),
  onMaximizeChange: () => () => undefined,
  toggleMaximize: async () => {
    notifyUnavailableDesktopApi();
    return false;
  }
};

export const WINDOW_CONTROLS = new Proxy<WindowControls>(UNAVAILABLE_WINDOW_CONTROLS, {
  get: (_target, property) =>
    Reflect.get(window.manticore?.windowControls ?? UNAVAILABLE_WINDOW_CONTROLS, property) ??
    Reflect.get(UNAVAILABLE_WINDOW_CONTROLS, property)
});

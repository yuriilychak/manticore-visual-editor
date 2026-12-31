import type { SxProps, Theme } from '@mui/material/styles';

import { AssetType } from '../../../../../../types';

import { ITEM_HEIGHT } from '../renameable-item/constants';

export { getProjectItemConfig, PROJECT_ITEM_CONFIG } from '../../../constants';

export type ProjectContextMenu = {
  contentType: AssetType;
  id: number;
  isOpen: boolean;
  left: number;
  top: number;
};
export const DEFAULT_PROJECT_CONTEXT_MENU: ProjectContextMenu = {
  contentType: AssetType.Project,
  id: 0,
  isOpen: false,
  left: 0,
  top: 0
};

export const DISABLED_ACTIONS: Record<string, boolean> = {};

export const PROJECT_ITEM_STYLES: Record<'root', SxProps<Theme>> = {
  root: {
    border: 1,
    borderColor: 'transparent',
    display: "flex",
    alignItems: "center",
    boxSizing: 'border-box',
    borderRadius: 1,
    minHeight: ITEM_HEIGHT,
    height: ITEM_HEIGHT,
    px: 0.5,
    transition: theme => theme.transitions.create('background-color'),
    '&:hover': { bgcolor: 'action.hover' },
    '&[aria-selected="true"], &[aria-selected="true"]:hover': { bgcolor: 'action.selected' },
    '&[data-menu-open="true"]': { borderColor: 'primary.main' }
  }
};

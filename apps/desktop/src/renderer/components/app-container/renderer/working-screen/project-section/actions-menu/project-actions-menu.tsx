import { type FC, memo, useCallback } from 'react';

import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import ContentPasteRounded from '@mui/icons-material/ContentPasteRounded';
import { Divider, Menu } from '@mui/material';

import { AssetType } from '../../../../../../../types';
import { COPY_SHORTCUT, PASTE_SHORTCUT } from '../../../../../../keyboard-shortcuts';
import { MENUBAR_STYLES } from '../../../../app-shell/title-bar/menubar/constants';
import { getProjectItemConfig, PROJECT_ITEM_CONFIG } from '../../../../constants';
import { useProjectStructure } from '../../../../project-structure-context';
import type { ActionButtonConfig } from '../../../../types';

import { RENAMEABLE_ITEM_ACTIONS, RENAMEABLE_ITEM_STYLES } from '../../renameable-item/constants';

import ProjectActionsMenuItem from './project-actions-menu-item';

const COPY_ACTION: ActionButtonConfig = {
  action: 'copy',
  shortcut: COPY_SHORTCUT,
  tooltipLocale: 'common.copy',
  Icon: ContentCopyRounded
};
const PASTE_ACTION: ActionButtonConfig = {
  action: 'paste',
  shortcut: PASTE_SHORTCUT,
  tooltipLocale: 'common.paste',
  Icon: ContentPasteRounded
};

type ProjectActionsMenuProps = {
  contextMenuPosition: { left: number; top: number };
  contentType: AssetType;
  disabledByAction: Record<string, boolean>;
  id: number;
  open: boolean;
  onAction: (action: string, contentType: AssetType, id: number) => void;
  onClose: () => void;
};

const ProjectActionsMenu: FC<ProjectActionsMenuProps> = ({
  contextMenuPosition,
  contentType,
  disabledByAction,
  id,
  open,
  onAction,
  onClose
}) => {
  const { contentById } = useProjectStructure();
  const config = contentById[id] ? getProjectItemConfig(contentById[id], contentById) : PROJECT_ITEM_CONFIG[contentType as Exclude<AssetType, AssetType.None>];
  const viewActions =
    contentType === AssetType.Project ? RENAMEABLE_ITEM_ACTIONS.viewProject : RENAMEABLE_ITEM_ACTIONS.viewContent;
  const clipboardActions = [
    ...(contentType === AssetType.Project ? [] : [COPY_ACTION]),
    ...(config.dropTargets ? [PASTE_ACTION] : [])
  ];
  const menuActions = config.actions ?? [];
  const handleMenuAction = useCallback(
    (action: string) => {
      onClose();
      onAction(action, contentType, id);
    },
    [contentType, id, onAction, onClose]
  );
  const handleClose = useCallback(
    (event: { stopPropagation?: () => void }) => {
      event.stopPropagation?.();
      onClose();
    },
    [onClose]
  );

  return (
    <Menu
      anchorPosition={contextMenuPosition}
      anchorReference="anchorPosition"
      onClose={handleClose}
      open={open}
      slotProps={{
        list: { sx: { p: 0.5 } },
        paper: { sx: { minWidth: 220 } }
      }}
      sx={MENUBAR_STYLES.menu}
      transitionDuration={0}
    >
      {viewActions.map((action) => (
        <ProjectActionsMenuItem
          action={action}
          disabled={disabledByAction[action.action]}
          key={action.action}
          onAction={handleMenuAction}
        />
      ))}
      {!!viewActions.length && !!clipboardActions.length && <Divider sx={RENAMEABLE_ITEM_STYLES.divider} />}
      {clipboardActions.map((action) => (
        <ProjectActionsMenuItem
          action={action}
          disabled={disabledByAction[action.action]}
          key={action.action}
          onAction={handleMenuAction}
        />
      ))}
      {!!clipboardActions.length && !!menuActions.length && <Divider sx={RENAMEABLE_ITEM_STYLES.divider} />}
      {menuActions.map((action) => (
        <ProjectActionsMenuItem
          action={action}
          disabled={disabledByAction[action.action]}
          key={action.action}
          onAction={handleMenuAction}
        />
      ))}
    </Menu>
  );
};

export default memo(ProjectActionsMenu);

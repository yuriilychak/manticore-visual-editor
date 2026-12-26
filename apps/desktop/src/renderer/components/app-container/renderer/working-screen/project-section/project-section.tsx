import { useVirtualizer } from '@tanstack/react-virtual';
import { type FC, type MouseEvent, useCallback, useEffect, useMemo, useState } from 'react';

import { Box, CircularProgress } from '@mui/material';

import { AssetType } from '../../../../../../types';
import { keyboardShortcuts, type KeyboardShortcutId } from '../../../../../keyboard-shortcuts';
import { ProjectItemId } from '../../../constants';
import { getChildrenIds } from '../../../helpers';
import { useProjectStructure } from '../../../project-structure-context';

import { ITEM_HEIGHT } from '../renameable-item/constants';

import { ProjectActionsMenu } from './actions-menu';
import { DISABLED_ACTIONS } from './constants';
import ProjectItem, { DEFAULT_PROJECT_CONTEXT_MENU, type ProjectContextMenu } from './project-item';
import ProjectVirtualRow from './project-virtual-row';

const estimateRowSize = () => ITEM_HEIGHT;
const ProjectSection: FC = () => {
  const { childrenIdsByParentId, contentById, expandedItemIds, isPasting, onAction, projectName, projectPath, selection, selectedIdSet, visibleProjectItems } = useProjectStructure();
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const getScrollElement = useCallback(() => scrollElement, [scrollElement]);
  const [editingId, setEditingId] = useState(ProjectItemId.Empty);
  const [contextMenu, setContextMenu] = useState<ProjectContextMenu>(DEFAULT_PROJECT_CONTEXT_MENU);
  const derivedSelectedIdSet = useMemo(() => new Set(selection), [selection]);
  const selectedIds = selectedIdSet ?? derivedSelectedIdSet;
  const virtualizer = useVirtualizer({
    count: visibleProjectItems.length,
    estimateSize: estimateRowSize,
    getScrollElement,
    overscan: 8
  });
  const handleListClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('[data-project-item]')) return;

    void onAction('selection-cleared', AssetType.Project, ProjectItemId.Project);
  };
  const handleCloseContextMenu = useCallback(() => setContextMenu(DEFAULT_PROJECT_CONTEXT_MENU), []);
  const handleContextMenuAction = useCallback((action: string, contentType: AssetType, id: number) => {
    if (action === 'rename') {
      setEditingId(id);
      return;
    }

    void onAction(action, contentType, id);
  }, [onAction]);
  const handleShortcut = useCallback((shortcutId: KeyboardShortcutId) => {
    if (shortcutId !== 'rename') return;

    setEditingId(selection.at(-1) ?? ProjectItemId.Project);
  }, [selection]);
  useEffect(() => keyboardShortcuts.subscribe(handleShortcut), [handleShortcut]);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.key !== 'ArrowUp' && event.key !== 'ArrowDown' && event.key !== 'Enter') ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        selection.length !== 1 ||
        (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]'))
      ) return;

      if (event.key === 'Enter') {
        const selectedItem = contentById[selection[0]];
        if (!selectedItem || !getChildrenIds(childrenIdsByParentId, selectedItem.id).length) return;

        event.preventDefault();
        event.stopImmediatePropagation();
        void onAction('expanded-item-toggled', selectedItem.type, selectedItem.id);
        return;
      }

      const items = [{ id: ProjectItemId.Project, type: AssetType.Project }, ...visibleProjectItems.map(({ id }) => ({ id, type: contentById[id]?.type }))];
      const currentIndex = items.findIndex(({ id }) => id === selection[0]);
      const nextIndex = currentIndex + (event.key === 'ArrowUp' ? -1 : 1);
      const nextItem = items[nextIndex];
      if (currentIndex < 0 || nextItem?.type === undefined) return;

      event.preventDefault();
      void onAction('select', nextItem.type, nextItem.id, { id: nextItem.id, isExtended: false, isRange: false });
      if (nextIndex === 0) virtualizer.scrollToOffset(0);
      else virtualizer.scrollToIndex(nextIndex - 1);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [childrenIdsByParentId, contentById, onAction, selection, visibleProjectItems, virtualizer]);
  useEffect(() => {
    if (!contextMenu.isOpen) return;

    const handleContextMenu = (event: globalThis.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      handleCloseContextMenu();
    };

    window.addEventListener('contextmenu', handleContextMenu, true);
    return () => window.removeEventListener('contextmenu', handleContextMenu, true);
  }, [contextMenu.isOpen, handleCloseContextMenu]);
  if (!projectPath) return null;

  return (
    <Box component="header" display="flex" flexDirection="column" height="100%" minHeight={0} p={1}>
      <ProjectItem
        contentType={AssetType.Project}
        dropTargetId={ProjectItemId.RootFolder}
        expanded={false}
        hasChildren={false}
        id={ProjectItemId.Project}
        isEditing={editingId === ProjectItemId.Project}
        isContextMenuOpen={contextMenu.isOpen && contextMenu.id === ProjectItemId.Project}
        isSelected={selectedIds.has(ProjectItemId.Project)}
        name={projectName}
        onAction={onAction}
        onEditingChange={setEditingId}
        setContextMenu={setContextMenu}
      />
      <Box
        flexGrow={1}
        minHeight={0}
        onClick={handleListClick}
        position="relative"
        ref={setScrollElement}
        sx={{ overflowX: 'hidden', overflowY: 'auto' }}
      >
        <Box height={virtualizer.getTotalSize()} position="relative">
          {virtualizer.getVirtualItems().map((virtualItem) => {
            const { depth, id } = visibleProjectItems[virtualItem.index];
            const item = contentById[id];
            return item ? (
              <ProjectVirtualRow
                depth={depth}
                hasChildren={getChildrenIds(childrenIdsByParentId, id).length > 0}
                isExpanded={expandedItemIds.has(item.id)}
                isEditing={editingId === item.id}
                isContextMenuOpen={contextMenu.isOpen && contextMenu.id === item.id}
                isSelected={selectedIds.has(item.id)}
                item={item}
                key={item.id}
                onAction={onAction}
                onEditingChange={setEditingId}
                setContextMenu={setContextMenu}
                start={virtualItem.start}
              />
            ) : null;
          })}
        </Box>
        {isPasting && (
          <Box alignItems="center" bgcolor="action.disabledBackground" display="flex" justifyContent="center" position="absolute" sx={{ inset: 0 }} zIndex={1}>
            <CircularProgress aria-label="Pasting project content" size={28} />
          </Box>
        )}
      </Box>
      <ProjectActionsMenu
        contentType={contextMenu.contentType}
        contextMenuPosition={contextMenu}
        disabledByAction={DISABLED_ACTIONS}
        id={contextMenu.id}
        onAction={handleContextMenuAction}
        onClose={handleCloseContextMenu}
        open={contextMenu.isOpen}
      />
    </Box>
  );
};

export default ProjectSection;

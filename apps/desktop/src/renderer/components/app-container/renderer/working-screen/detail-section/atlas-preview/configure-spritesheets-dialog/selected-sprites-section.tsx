import type { ProjectContent } from '@manticore/project/types';
import { type DragEventHandler, memo, type MouseEventHandler } from 'react';

import { Box, Paper } from '@mui/material';

import { AssetType } from '../../../../../../../../types';
import { withLocalizedProps } from '../../../../../../../localization';

import { SPRITE_SECTION_HEIGHT, SPRITE_SECTION_WIDTH } from './constants';
import SpriteImage from './sprite-image';
import { useSpriteRows } from './use-sprite-rows';

const SELECTED_SPRITES_LOCALE_KEYS = { selectedSpritesLabel: 'details.selectedSprites' };

type SelectedSpritesSectionProps = {
  contentById: Readonly<Record<number, ProjectContent>>;
  onDragStart: (id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => void;
  onDrop: (id: number) => void;
  onRemove: (id: number) => void;
  onSelect: (id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => void;
  projectPath: string;
  selectedIds: ReadonlySet<number>;
  selectedSpritesLabel: string;
  spriteIds: readonly number[];
};

const SelectedSpritesSection = ({
  contentById,
  onDragStart,
  onDrop,
  onRemove,
  onSelect,
  projectPath,
  selectedIds,
  selectedSpritesLabel,
  spriteIds
}: SelectedSpritesSectionProps) => {
  const { listRef, rows, totalSize } = useSpriteRows(spriteIds.length);
  return (
    <Paper
      component="section"
      elevation={0}
      sx={{
        bgcolor: 'grey.900',
        display: 'flex',
        flex: { xs: '1 1 auto', md: '0 0 272px' },
        flexDirection: 'column',
        height: SPRITE_SECTION_HEIGHT,
        minWidth: 0,
        overflow: 'hidden',
        width: { xs: '100%', md: SPRITE_SECTION_WIDTH }
      }}
    >
      <Box
        aria-label={selectedSpritesLabel}
        ref={listRef}
        display="flex"
        flex={1}
        flexDirection="column"
        gap={1}
        overflow="auto"
        p={1}
        pr={0}
      >
        <Box flexShrink={0} height={totalSize} position="relative">
          {rows.map(({ index, start }) => {
            const id = spriteIds[index];
            if (contentById[id]?.type !== AssetType.Image) return null;
            return (
              <Box key={id} position="absolute" top={start} width="100%">
                <SpriteImage
                  draggable
                  image={contentById[id]}
                  onDragStart={onDragStart}
                  onDrop={onDrop}
                  onRemove={onRemove}
                  onSelect={onSelect}
                  projectPath={projectPath}
                  selected={selectedIds.has(id)}
                />
              </Box>
            );
          })}
        </Box>
      </Box>
    </Paper>
  );
};

const LocalizedSelectedSpritesSection = withLocalizedProps(SELECTED_SPRITES_LOCALE_KEYS)(SelectedSpritesSection);

export default memo(LocalizedSelectedSpritesSection);

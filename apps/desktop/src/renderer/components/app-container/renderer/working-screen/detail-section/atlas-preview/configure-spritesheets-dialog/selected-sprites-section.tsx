import type { ProjectContent } from '@manticore/project/types';
import { type DragEventHandler, memo, type MouseEventHandler } from 'react';

import { Box, Paper } from '@mui/material';

import { AssetType } from '../../../../../../../../types';
import { withLocalizedProps } from '../../../../../../../localization';

import { SPRITE_SECTION_HEIGHT, SPRITE_SECTION_WIDTH } from './constants';
import SpriteImage from './sprite-image';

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
}: SelectedSpritesSectionProps) => (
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
        display="flex"
        flex={1}
        flexDirection="column"
        gap={1}
        overflow="auto"
        p={1}
        pr={0}
      >
        {spriteIds.map((id) => contentById[id]?.type === AssetType.Image ? (
          <SpriteImage
            draggable
            image={contentById[id]}
            key={id}
            onDragStart={onDragStart}
            onDrop={onDrop}
            onRemove={onRemove}
            onSelect={onSelect}
            projectPath={projectPath}
            selected={selectedIds.has(id)}
          />
        ) : null)}
      </Box>
    </Paper>
);

const LocalizedSelectedSpritesSection = withLocalizedProps(SELECTED_SPRITES_LOCALE_KEYS)(SelectedSpritesSection);

export default memo(LocalizedSelectedSpritesSection);

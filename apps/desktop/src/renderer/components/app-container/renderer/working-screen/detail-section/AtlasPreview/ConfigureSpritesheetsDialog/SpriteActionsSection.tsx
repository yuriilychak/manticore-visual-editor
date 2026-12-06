import { memo, useCallback } from 'react';

import ArrowDownwardRounded from '@mui/icons-material/ArrowDownwardRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import ArrowUpwardRounded from '@mui/icons-material/ArrowUpwardRounded';
import { Box, IconButton } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';

const SPRITE_ACTIONS_LOCALE_KEYS = {
  addSpritesLabel: 'details.addSpritesToSpritesheet',
  moveSpritesDownLabel: 'details.moveSelectedSpritesDown',
  moveSpritesUpLabel: 'details.moveSelectedSpritesUp'
};

type SpriteActionsSectionProps = {
  addSpritesLabel: string;
  canMoveDown: boolean;
  canMoveUp: boolean;
  hasCheckedImages: boolean;
  moveSpritesDownLabel: string;
  moveSpritesUpLabel: string;
  onAddSprites: () => void;
  onMoveSprites: (direction: -1 | 1) => void;
};

/**
 * Keeps the image-list controls out of the category-input render path.  The
 * category fields update on every keystroke, whereas these controls only need
 * to update when the image/selection state changes.
 */
const SpriteActionsSection = ({
  addSpritesLabel,
  canMoveDown,
  canMoveUp,
  hasCheckedImages,
  moveSpritesDownLabel,
  moveSpritesUpLabel,
  onAddSprites,
  onMoveSprites
}: SpriteActionsSectionProps) => {
  const moveUp = useCallback(() => onMoveSprites(-1), [onMoveSprites]);
  const moveDown = useCallback(() => onMoveSprites(1), [onMoveSprites]);

  return (
    <Box alignItems="center" display="flex" flexDirection="column" justifyContent="center" px={0.25}>
      <IconButton aria-label={addSpritesLabel} disabled={!hasCheckedImages} onClick={onAddSprites}>
        <ArrowForwardRounded />
      </IconButton>
      <IconButton aria-label={moveSpritesUpLabel} disabled={!canMoveUp} onClick={moveUp}>
        <ArrowUpwardRounded />
      </IconButton>
      <IconButton aria-label={moveSpritesDownLabel} disabled={!canMoveDown} onClick={moveDown}>
        <ArrowDownwardRounded />
      </IconButton>
    </Box>
  );
};

const LocalizedSpriteActionsSection = withLocalizedProps(SPRITE_ACTIONS_LOCALE_KEYS)(SpriteActionsSection);

export default memo(LocalizedSpriteActionsSection);

import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';

import { SPRITE_PREVIEW_SIZE, SPRITE_SECTION_HEIGHT, SPRITE_SECTION_HORIZONTAL_PADDING, SPRITE_SECTION_WIDTH } from '../constants';

export const ANIMATION_PRIMARY_INPUT_IDS = ['width', 'height', 'fps'] as const;
export const ANIMATION_OFFSET_INPUT_IDS = ['animationOffsetX', 'animationOffsetY', 'frameOffsetX', 'frameOffsetY'] as const;
export const PLAYING_CONFIG = { PlayIcon: PauseRounded };
export const PAUSED_CONFIG = { PlayIcon: PlayArrowRounded };
export const POSITIVE_NUMBER_INPUT_SLOT_PROPS = { htmlInput: { min: 1, step: 1 } };
export const NUMBER_INPUT_SLOT_PROPS = { htmlInput: { step: 1 } };
export const ANIMATION_SETTINGS_SX = {
  numberInput: {
    flex: 1,
    minWidth: 0,
    '& input[type=number]': { MozAppearance: 'textfield' },
    '& input[type=number]::-webkit-inner-spin-button, & input[type=number]::-webkit-outer-spin-button': {
      WebkitAppearance: 'none', margin: 0
    }
  },
  root: {
    bgcolor: 'background.paper', backgroundImage: 'var(--Paper-overlay)', display: 'flex',
    flex: { xs: '1 1 auto', md: '0 0 272px' }, flexDirection: 'column', height: SPRITE_SECTION_HEIGHT,
    minWidth: 0, overflow: 'hidden', px: `${SPRITE_SECTION_HORIZONTAL_PADDING}px`, width: { xs: '100%', md: SPRITE_SECTION_WIDTH }
  },
  settingsRow: { alignItems: 'center', display: 'flex', gap: 0.5, marginLeft: 'auto', marginRight: 'auto', marginTop: 1, width: SPRITE_PREVIEW_SIZE }
} as const;
export const ANIMATION_PREVIEW_SX = {
  characterRoot: { border: 1, borderColor: 'primary.main', position: 'relative', transformOrigin: 'center' },
  root: {
    alignItems: 'center',
    bgcolor: 'background.default',
    backgroundImage:
      'conic-gradient(rgba(255, 255, 255, 0.08) 25%, rgba(0, 0, 0, 0.08) 0 50%, rgba(255, 255, 255, 0.08) 0 75%, rgba(0, 0, 0, 0.08) 0)',
    backgroundSize: '16px 16px',
    display: 'flex',
    height: SPRITE_PREVIEW_SIZE,
    justifyContent: 'center',
    marginLeft: 'auto',
    marginRight: 'auto',
    overflow: 'hidden',
    position: 'relative',
    width: SPRITE_PREVIEW_SIZE
  },
  spriteImage: { imageRendering: 'pixelated', position: 'absolute' }
} as const;
export const POSITIVE_NUMBER_INPUT_PROPS = {
  size: 'small', slotProps: POSITIVE_NUMBER_INPUT_SLOT_PROPS, sx: ANIMATION_SETTINGS_SX.numberInput, type: 'number'
} as const;
export const NUMBER_INPUT_PROPS = {
  size: 'small', slotProps: NUMBER_INPUT_SLOT_PROPS, sx: ANIMATION_SETTINGS_SX.numberInput, type: 'number'
} as const;
export const POSITIVE_INPUT_ROW_CONFIG = { ids: ANIMATION_PRIMARY_INPUT_IDS, inputProps: POSITIVE_NUMBER_INPUT_PROPS };
export const OFFSET_INPUT_ROW_CONFIG = { ids: ANIMATION_OFFSET_INPUT_IDS, inputProps: NUMBER_INPUT_PROPS };

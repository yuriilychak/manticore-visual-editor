export const SPRITE_SECTION_HEIGHT = 384;
export const SPRITE_PREVIEW_SIZE = 256;
export const SPRITE_SECTION_HORIZONTAL_PADDING = 8;
export const SPRITE_SECTION_WIDTH = SPRITE_PREVIEW_SIZE + SPRITE_SECTION_HORIZONTAL_PADDING * 2;

export const ATLAS_IMAGES_SX = {
  clearSearchButton: { p: 0 },
  imageList: { display: 'flex', flex: 1, flexDirection: 'column', gap: 1, overflow: 'auto', p: 1, pr: 0 },
  input: {
    '& .MuiInputAdornment-positionStart': { mr: 0.25 },
    '& .MuiInputAdornment-root': { m: 0 },
    '& .MuiInputBase-input': { fontSize: 10, py: 0.25 },
    '& .MuiInputBase-root': { height: 24, px: 0.5 },
    m: 1
  },
  paper: { bgcolor: 'grey.900', display: 'flex', flex: 1, flexDirection: 'column', minWidth: 0, overflow: 'hidden' },
  root: {
    display: 'flex',
    flex: { xs: '1 1 auto', md: '0 0 272px' },
    flexDirection: 'column',
    height: SPRITE_SECTION_HEIGHT,
    minWidth: 0,
    width: { xs: '100%', md: SPRITE_SECTION_WIDTH }
  },
  searchIcon: { fontSize: 14 }
} as const;

export const DEFAULT_SKIN = 'Default';
export const DEFAULT_ANIMATION = 'Default';
export const CONFIGURE_SPRITESHEETS_CONTENT_LOCALE_KEYS = { cancelLabel: 'common.cancel', loadError: 'details.spritesheetLoadError', saveError: 'details.spritesheetSaveError', saveLabel: 'common.save' };

import { useLayout, usePackFailed } from '@bitmap-font/store';
import { MAX_ATLAS_SIZE } from '@bitmap-font/store/atlas-limits';
import { type FC, memo } from 'react';
import { useTranslation } from 'react-i18next';

import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import Box from '@mui/material/Box';

import PackView from '../pack-view';
import type { AtlasControls } from '../reducer';

import type { CombinedFontPreview } from './use-combined-font-preview';

const MainView: FC<
  AtlasControls & { font: CombinedFontPreview | null; error: string | null; atlasIndex: number; atlasName: string }
> = ({ font, error, atlasIndex, atlasName, ...controls }) => {
  const { t } = useTranslation();
  const packFailed = usePackFailed();
  const { packWidth } = useLayout();

  return (
    <Box
      sx={{
        position: 'relative',
        display: 'flex',
        flex: 1,
        minHeight: 0,
        flexDirection: 'column',
        bgcolor: 'background.default'
      }}
    >
      {packFailed || error ? (
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: '100%',
            zIndex: 10,
            textAlign: 'center',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            fontSize: '12px',
            padding: '2px',
            animationName: 'slideDown',
            animationDuration: '300ms',
            bgcolor: 'error.main',
            '@keyframes slideDown': {
              from: {
                opacity: 0,
                transform: 'translate(0, -100%)'
              },
              to: {
                opacity: 1,
                transform: 'translate(0, 0)'
              }
            }
          }}
        >
          <ErrorOutlineIcon sx={{ mr: '5px' }} fontSize="inherit" />
          {error ??
            (packWidth > MAX_ATLAS_SIZE
              ? t('bitmapFont.atlasTooLarge', { limit: MAX_ATLAS_SIZE })
              : t('bitmapFont.packingFailed'))}
        </Box>
      ) : null}
      <PackView {...controls} font={font} atlasIndex={atlasIndex} atlasName={atlasName} />
    </Box>
  );
};

export default memo(MainView);

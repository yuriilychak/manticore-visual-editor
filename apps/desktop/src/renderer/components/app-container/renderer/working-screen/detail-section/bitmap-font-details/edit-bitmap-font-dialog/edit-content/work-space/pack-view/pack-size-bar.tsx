import { MAX_ATLAS_SIZE } from '@bitmap-font/store/atlas-limits';
import type { CanvasSource } from '@bitmap-font/store/types';
import { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';

const PackSizeBar: FunctionComponent<{ atlas: CanvasSource | null }> = ({ atlas }) => {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        flex: '0 0 auto',
        whiteSpace: 'nowrap',
        fontSize: '12px',
        color: '#fff'
      }}
    >
      {atlas
        ? t(atlas.width > MAX_ATLAS_SIZE ? 'bitmapFont.atlasRequired' : 'bitmapFont.atlasPacked', {
            width: atlas.width,
            height: atlas.height
          })
        : t('bitmapFont.calculatingAtlas')}
    </Box>
  );
};

export default PackSizeBar;

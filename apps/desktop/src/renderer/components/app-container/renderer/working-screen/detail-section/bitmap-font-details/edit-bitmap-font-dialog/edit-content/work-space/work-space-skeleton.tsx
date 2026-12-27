import { STYLES } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Skeleton, Typography } from '@mui/material';

import CanvasSpinner from './canvas-spinner';

const WorkSpaceSkeleton: FC = () => {
  const { t } = useTranslation();
  return (
    <>
      <Box sx={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
        <Box sx={{ bgcolor: 'background.paper', height: 34, px: 1 }}>
          <Skeleton height={34} width={80} />
        </Box>
        <Box sx={{ position: 'relative', bgcolor: 'background.default', flex: 1, minHeight: 0 }}>
          <CanvasSpinner canvas="atlas" />
        </Box>
      </Box>
      <Box sx={{ ...STYLES.previewRow, flex: '0 0 160px' }}>
        <Box sx={{ bgcolor: 'background.paper', flex: '0 0 300px', px: 2, py: '8px' }}>
          <Typography>{sectionTitle(t, 'preview')}</Typography>
          <Skeleton height={32} />
          <Skeleton height={60} variant="rectangular" />
        </Box>
        <Box sx={{ position: 'relative', bgcolor: 'background.paper', flex: 1, minWidth: 0 }}>
          <CanvasSpinner canvas="preview" />
        </Box>
      </Box>
    </>
  );
};

export default WorkSpaceSkeleton;

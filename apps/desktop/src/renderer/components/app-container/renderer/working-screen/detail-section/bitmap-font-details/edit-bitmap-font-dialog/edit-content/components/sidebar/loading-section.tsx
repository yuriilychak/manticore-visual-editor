import type { SidebarSectionId } from '@bitmap-font/types';
import type { FC } from 'react';

import { Box, Skeleton } from '@mui/material';

import SectionHeader from '../section-header';

const LoadingSection: FC<{ section: SidebarSectionId }> = ({ section }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 34, border: 1, borderColor: 'divider' }}>
    <SectionHeader section={section} loading />
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, px: 1, pb: 1, overflow: 'hidden' }}>
      <Skeleton height={32} />
      <Skeleton height={32} />
    </Box>
  </Box>
);

export default LoadingSection;

import { STYLES } from '@bitmap-font/constants';
import type { FC } from 'react';

import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Box, Skeleton, Typography } from '@mui/material';

const LoadingSection: FC<{ title: string }> = ({ title }) => (
  <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
    <Box sx={{ alignItems: 'center', display: 'flex', justifyContent: 'space-between', minHeight: 32, px: 1 }}>
      <Typography variant="subtitle2">{title}</Typography>
      <ExpandMoreIcon sx={STYLES.expandIcon} />
    </Box>
    <Box sx={{ px: 1, pb: 1 }}>
      <Skeleton height={32} />
      <Skeleton height={32} />
    </Box>
  </Box>
);

export default LoadingSection;

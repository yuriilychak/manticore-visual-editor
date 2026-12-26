import type { FC } from 'react';

import { Box, Skeleton, Typography } from '@mui/material';

import Sidebar from '../../editor/app/components/sidebar';

import { LoadingSection } from './loading-section';

const LoadingLayout: FC<{ label: string }> = ({ label }) => (
  <Box
    aria-label={label}
    role="status"
    sx={{ position: 'absolute', inset: '0 8px', display: 'flex', gap: 0.5, overflow: 'hidden', p: 0.5 }}
  >
    <Sidebar title="Font Config" width="256px">
      <LoadingSection title="Font" />
      <LoadingSection title="Glyphs" />
      <LoadingSection title="Global Metric Adjustments" />
    </Sidebar>
    <Box sx={{ display: 'flex', flex: 1, flexDirection: 'column', gap: 0.5, minHeight: 0, width: 0 }}>
      <Box sx={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
        <Box sx={{ bgcolor: 'background.paper', height: 34, px: 1 }}>
          <Skeleton height={34} width={80} />
        </Box>
        <Box
          sx={{
            alignItems: 'center',
            bgcolor: 'background.default',
            display: 'flex',
            flex: 1,
            justifyContent: 'center',
            minHeight: 0
          }}
        >
          <Skeleton height={160} variant="rectangular" width={160} />
        </Box>
      </Box>
      <Box sx={{ bgcolor: 'background.paper', display: 'flex', flex: '0 0 160px', minHeight: 0 }}>
        <Box sx={{ borderColor: 'divider', borderRight: 1, flex: '0 0 300px', p: 2 }}>
          <Typography>Preview</Typography>
          <Skeleton height={32} />
          <Skeleton height={60} variant="rectangular" />
        </Box>
        <Box sx={{ alignItems: 'center', display: 'flex', flex: 1, justifyContent: 'center', minWidth: 0 }}>
          <Skeleton height={80} variant="rectangular" width="70%" />
        </Box>
      </Box>
    </Box>
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minHeight: 0, width: 300 }}>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar title="Style Config" width="100%">
          <LoadingSection title="Fill" />
          <LoadingSection title="Outline" />
          <LoadingSection title="Shadow" />
          <LoadingSection title="Inner Shadow" />
        </Sidebar>
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar title="Image Glyphs" width="100%">
          <Skeleton height={40} sx={{ mx: 2 }} />
        </Sidebar>
      </Box>
    </Box>
  </Box>
);

export default LoadingLayout;

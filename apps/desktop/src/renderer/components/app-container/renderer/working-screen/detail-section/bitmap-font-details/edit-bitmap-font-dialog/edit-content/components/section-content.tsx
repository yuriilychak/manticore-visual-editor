import type { SectionProps } from '@bitmap-font/types';
import type { FC, ReactNode } from 'react';

import { Box } from '@mui/material';

type Props = SectionProps & { children: ReactNode; skeleton: ReactNode };

const SectionContent: FC<Props> = ({ phase, children, skeleton }) => (
  <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, position: 'relative', overflow: 'hidden' }}>
    {phase !== 'ready' && phase !== 'saving' ? (
      <Box aria-hidden sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {skeleton}
      </Box>
    ) : (
      <Box
        sx={{
          height: '100%',
          overflow: 'hidden auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 0.5
        }}
      >
        {children}
      </Box>
    )}
  </Box>
);

export default SectionContent;

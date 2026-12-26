import type { FC } from 'react';

import { Box, CircularProgress } from '@mui/material';

type Props = { canvas: 'atlas' | 'preview'; color?: string };

const CanvasSpinner: FC<Props> = ({ canvas, color = 'text.primary' }) => (
  <Box
    aria-label={`Regenerating ${canvas}`}
    role="status"
    sx={{
      position: 'absolute',
      inset: 0,
      zIndex: canvas === 'atlas' ? 1 : 20,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
      color
    }}
  >
    <CircularProgress color="inherit" size={canvas === 'atlas' ? 40 : 32} />
  </Box>
);

export default CanvasSpinner;

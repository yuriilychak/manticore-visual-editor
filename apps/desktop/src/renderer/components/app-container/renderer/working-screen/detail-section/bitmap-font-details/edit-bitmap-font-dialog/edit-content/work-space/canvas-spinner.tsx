import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, CircularProgress } from '@mui/material';

type Props = { canvas: 'atlas' | 'preview'; color?: string };

const CanvasSpinner: FC<Props> = ({ canvas, color = 'text.primary' }) => {
  const { t } = useTranslation();
  return (
    <Box
      aria-label={t(canvas === 'atlas' ? 'bitmapFont.regeneratingAtlas' : 'bitmapFont.regeneratingPreview')}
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
};

export default CanvasSpinner;

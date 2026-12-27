import { type FC, useContext } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, CircularProgress } from '@mui/material';

import { SavingContext } from './saving-context';

type Props = { loading?: boolean; canvas: 'atlas' | 'preview'; color?: string };

const CanvasSpinner: FC<Props> = ({ canvas, loading = true, color = 'text.primary' }) => {
  const { t } = useTranslation();
  const isSaving = useContext(SavingContext);
  if (!loading && !isSaving) return null;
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

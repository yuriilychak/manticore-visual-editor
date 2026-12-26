import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, DialogContent, LinearProgress, Typography } from '@mui/material';

import type { BitmapFontDialogProps } from '../../use-bitmap-font-project';

import { useGenerationContent } from './use-generation-content';

type Props = Omit<BitmapFontDialogProps, 'onClose'> & {
  version: number;
  onCloseEnabledChange: (enabled: boolean) => void;
};

const GenerationContent: FC<Props> = ({ item, version, onStatusChange, onCloseEnabledChange }) => {
  const { t } = useTranslation();
  const { stage, progress, progressVariant, elapsedTime, error } = useGenerationContent(
    item,
    version,
    onStatusChange,
    onCloseEnabledChange
  );

  return (
    <DialogContent>
      <Typography variant="body2" sx={{ mb: 2 }}>
        {stage}
      </Typography>
      <LinearProgress variant={progressVariant} value={progress} />
      {elapsedTime && (
        <Typography color="text.secondary" variant="caption" sx={{ display: 'block', mt: 1 }}>
          {t(progress > 0 ? 'bitmapFont.elapsedWithProgress' : 'bitmapFont.elapsed', { time: elapsedTime, progress })}
        </Typography>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}
    </DialogContent>
  );
};

export default GenerationContent;

import { type FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Dialog, DialogActions, DialogContent, LinearProgress, Typography } from '@mui/material';

export type AtlasGenerationProgress = { atlas: number; progress: number; status: string; total: number };

type AtlasGenerationProgressDialogProps = {
  progress: AtlasGenerationProgress | null;
  total: number;
  open: boolean;
  onCancel: () => void;
};

const AtlasGenerationProgressDialog: FC<AtlasGenerationProgressDialogProps> = ({ onCancel, open, progress, total }) => {
  const { t } = useTranslation();

  return <Dialog aria-labelledby="atlas-generation-progress-title" disableEscapeKeyDown open={open}>
    <DialogContent sx={{ minWidth: 280 }}>
      <Typography id="atlas-generation-progress-title" mb={2} variant="body1">
        {t('details.generatingAtlas', { current: progress?.atlas ?? 0, total: progress?.total ?? total })}
      </Typography>
      <LinearProgress aria-label={progress?.status} value={progress?.progress ?? 0} variant="determinate" />
      <Typography color="text.secondary" mt={1} variant="body2">{progress?.status}</Typography>
    </DialogContent>
    <DialogActions>
      <Button onClick={onCancel}>{t('common.cancel')}</Button>
    </DialogActions>
  </Dialog>;
};

export default AtlasGenerationProgressDialog;

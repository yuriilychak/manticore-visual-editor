import { type FC, memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Dialog, DialogActions, DialogTitle } from '@mui/material';

import type { BitmapFontDialogProps } from '../bitmap-font-project';

import { GenerationContent } from './generation-content';

type Props = BitmapFontDialogProps & { open: boolean; version?: number };

const GenerateBitmapFontDialog: FC<Props> = ({ item, open, version, onClose, onStatusChange }) => {
  const { t } = useTranslation();
  const [isCloseEnabled, setCloseEnabled] = useState(false);
  const resetCloseGuard = useCallback(() => setCloseEnabled(false), []);

  if (version === undefined) return null;

  return (
    <Dialog
      disableEscapeKeyDown
      fullWidth
      maxWidth="sm"
      onClose={isCloseEnabled ? onClose : undefined}
      onTransitionExited={resetCloseGuard}
      open={open}
    >
      <DialogTitle>{t('bitmapFont.generateTitle')}</DialogTitle>
      <GenerationContent
        item={item}
        version={version}
        onStatusChange={onStatusChange}
        onCloseEnabledChange={setCloseEnabled}
      />
      <DialogActions>
        <Button disabled={!isCloseEnabled} onClick={onClose}>
          {t('common.close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default memo(GenerateBitmapFontDialog);

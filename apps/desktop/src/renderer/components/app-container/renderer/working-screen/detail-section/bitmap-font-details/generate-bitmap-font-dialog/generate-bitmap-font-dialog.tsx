import { type FC, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Dialog, DialogActions, DialogTitle } from '@mui/material';

import type { BitmapFontDialogProps } from '../use-bitmap-font-project';

import { GenerationContent } from './generation-content';

const GenerateBitmapFontDialog: FC<BitmapFontDialogProps & { version: number }> = ({
  item,
  version,
  onClose,
  onStatusChange
}) => {
  const { t } = useTranslation();
  const [isCloseEnabled, setCloseEnabled] = useState(false);
  const closeDialog = () => {
    if (isCloseEnabled) onClose();
  };

  return (
    <Dialog onClose={closeDialog} open fullWidth maxWidth="sm">
      <DialogTitle>{t('bitmapFont.generateTitle')}</DialogTitle>
      <GenerationContent
        item={item}
        version={version}
        onStatusChange={onStatusChange}
        onCloseEnabledChange={setCloseEnabled}
      />
      <DialogActions>
        <Button disabled={!isCloseEnabled} onClick={closeDialog}>
          {t('common.close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default GenerateBitmapFontDialog;

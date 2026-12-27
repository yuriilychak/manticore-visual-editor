import { type FC, useState } from 'react';
import { useTranslation } from 'react-i18next';

import CloseIcon from '@mui/icons-material/Close';
import { Dialog, DialogTitle, IconButton } from '@mui/material';

import type { BitmapFontDialogProps } from '../bitmap-font-project';

import { EditContent } from './edit-content';

type Props = BitmapFontDialogProps & { open: boolean };

const EditBitmapFontDialog: FC<Props> = ({ item, open, onClose, onStatusChange }) => {
  const { t } = useTranslation();
  const [isLoading, setLoading] = useState(true);

  return (
    <Dialog disableEscapeKeyDown={isLoading} fullScreen onClose={isLoading ? undefined : onClose} open={open}>
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', justifyContent: 'space-between' }}>
        {t('bitmapFont.editorTitle')}
        <IconButton aria-label={t('common.close')} disabled={isLoading} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <EditContent item={item} onClose={onClose} onLoadingChange={setLoading} onStatusChange={onStatusChange} />
    </Dialog>
  );
};

export default EditBitmapFontDialog;

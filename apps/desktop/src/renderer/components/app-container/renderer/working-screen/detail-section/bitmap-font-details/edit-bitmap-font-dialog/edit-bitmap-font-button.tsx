import { type FC, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@mui/material';

import type { BitmapFontDialogProps } from '../bitmap-font-project';

import EditBitmapFontDialog from './edit-bitmap-font-dialog';

const EditBitmapFontButton: FC<Omit<BitmapFontDialogProps, 'onClose'>> = ({ item, onStatusChange }) => {
  const { t } = useTranslation();
  const [isOpen, setOpen] = useState(false);
  const openDialog = () => setOpen(true);
  const closeDialog = () => setOpen(false);

  return (
    <>
      <Button onClick={openDialog} size="small" variant="outlined">
        {t('common.edit')}
      </Button>
      {isOpen && <EditBitmapFontDialog item={item} onClose={closeDialog} onStatusChange={onStatusChange} />}
    </>
  );
};

export default EditBitmapFontButton;

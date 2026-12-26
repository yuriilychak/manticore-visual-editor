import { memo } from 'react';

import { Dialog, DialogTitle } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';

import ConfigureSpritesheetsDialogContent from './configure-spritesheets-dialog-content';

const CONFIGURE_SPRITESHEETS_DIALOG_LOCALE_KEYS = { title: 'details.configureSpritesheets' };

type ConfigureSpritesheetsDialogProps = {
  atlasId: number;
  onClose: () => void;
  open: boolean;
  title: string;
};

const ConfigureSpritesheetsDialog = ({ atlasId, onClose, open, title }: ConfigureSpritesheetsDialogProps) => (
    <Dialog maxWidth={false} onClose={onClose} open={open}>
      <DialogTitle>{title}</DialogTitle>
      <ConfigureSpritesheetsDialogContent atlasId={atlasId} onClose={onClose} />
    </Dialog>
);

const LocalizedConfigureSpritesheetsDialog = withLocalizedProps(CONFIGURE_SPRITESHEETS_DIALOG_LOCALE_KEYS)(ConfigureSpritesheetsDialog);

export default memo(LocalizedConfigureSpritesheetsDialog);

import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Button, DialogActions, DialogContent } from '@mui/material';

import type { BitmapFontDialogProps } from '../../bitmap-font-project';

import LeftBar from './left-bar';
import RightBar from './right-bar';
import { useEditContent } from './use-edit-content';
import WorkSpace from './work-space';

type Props = BitmapFontDialogProps & { onLoadingChange: (loading: boolean) => void };

const EditContent: FC<Props> = ({ item, onClose, onLoadingChange, onStatusChange }) => {
  const { t } = useTranslation();
  const { isReady, isLoading, phase, error, applyAll, saveAndCloseEditor } = useEditContent(
    item,
    onClose,
    onStatusChange,
    onLoadingChange
  );

  return (
    <>
      <DialogContent
        role={isLoading ? 'status' : undefined}
        aria-label={isLoading ? t('bitmapFont.editorLoading') : undefined}
        aria-busy={isLoading}
        sx={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          gap: 0.5,
          p: '4px 12px !important',
          userSelect: 'none'
        }}
      >
        {phase !== 'failed' && (
          <>
            <LeftBar phase={phase} />
            <WorkSpace phase={phase} />
            <RightBar phase={phase} />
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ borderTop: 1, borderColor: 'divider', px: 3, py: 1.5 }}>
        {error && (
          <Alert severity="error" sx={{ flex: 1, mr: 2 }}>
            {error}
          </Alert>
        )}
        <Button disabled={isLoading} onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button disabled={!isReady} onClick={applyAll}>
          Apply All
        </Button>
        <Button disabled={!isReady} onClick={saveAndCloseEditor} variant="contained">
          {t('common.save')}
        </Button>
      </DialogActions>
    </>
  );
};

export default EditContent;

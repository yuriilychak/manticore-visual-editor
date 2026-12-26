import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Box, Button, DialogActions, DialogContent } from '@mui/material';

import type { BitmapFontDialogProps } from '../../bitmap-font-project';

import LeftBar from '../editor/app/layout/left-bar';
import RightBar from '../editor/app/layout/right-bar';
import WorkSpace from '../editor/app/layout/work-space';

import { LoadingLayout } from './loading-layout';
import { useEditContent } from './use-edit-content';

type Props = BitmapFontDialogProps & { onLoadingChange: (loading: boolean) => void };

const EditContent: FC<Props> = ({ item, onClose, onLoadingChange, onStatusChange }) => {
  const { t } = useTranslation();
  const { isReady, isLoading, renderEditor, error, applyAll, saveAndCloseEditor } = useEditContent(
    item,
    onClose,
    onStatusChange,
    onLoadingChange
  );

  return (
    <>
      <DialogContent
        sx={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          p: '0 8px !important',
          position: 'relative',
          userSelect: 'none'
        }}
      >
        {renderEditor && (
          <Box
            sx={{
              display: 'flex',
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              gap: 0.5,
              p: 0.5,
              visibility: isLoading ? 'hidden' : 'visible'
            }}
          >
            <LeftBar />
            <WorkSpace />
            <RightBar />
          </Box>
        )}
        {isLoading && <LoadingLayout label={t('bitmapFont.editorLoading')} />}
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

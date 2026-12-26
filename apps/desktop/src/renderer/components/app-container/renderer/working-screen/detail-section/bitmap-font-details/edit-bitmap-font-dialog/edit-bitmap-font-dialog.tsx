import type { BitmapFontImageAsset } from '@manticore/project';
import { type FC, useCallback, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import CloseIcon from '@mui/icons-material/Close';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton } from '@mui/material';

import BitmapFontApp, { type BitmapFontAppHandle } from '../editor/app/app';
import { type BitmapFontDialogProps, useBitmapFontProject } from '../use-bitmap-font-project';

import { editReducer, INITIAL_STATE } from './reducer';

const EditBitmapFontDialog: FC<BitmapFontDialogProps> = ({ item, onClose, onStatusChange }) => {
  const { t } = useTranslation();
  const [{ project, phase, error }, dispatch] = useReducer(editReducer, INITIAL_STATE);
  const projectPath = useBitmapFontProject(item, false, dispatch);
  const editorReady = phase === 'ready';
  const saving = phase === 'saving';
  const appRef = useRef<BitmapFontAppHandle>(null);
  const reportError = useCallback((error: Error) => dispatch({ type: 'error', message: error.message }), []);
  const markEditorReady = useCallback(() => dispatch({ type: 'ready' }), []);
  const saveEditor = useCallback(
    async (data: Uint8Array, images?: BitmapFontImageAsset[]) => {
      if (!window.manticore?.saveBitmapFontData) throw new Error('Bitmap font saving is unavailable.');
      if (images) await window.manticore.saveBitmapFontData(projectPath, item.id, data, images);
      else await window.manticore.saveBitmapFontData(projectPath, item.id, data);
      const status = await window.manticore.loadBitmapFontStatus?.(projectPath, item.id);
      if (status) onStatusChange(status);
    },
    [item.id, onStatusChange, projectPath]
  );

  const applyAll = () => appRef.current?.applyAll();
  const closeDialog = () => {
    if (saving) return;
    onClose();
  };

  const saveAndCloseEditor = async () => {
    if (!editorReady || !appRef.current) return;
    dispatch({ type: 'save' });
    try {
      await appRef.current.save();
      onClose();
    } catch (error) {
      dispatch({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not save bitmap font settings.'
      });
    }
  };

  return (
    <Dialog fullScreen onClose={closeDialog} open>
      <DialogTitle sx={{ alignItems: 'center', display: 'flex', justifyContent: 'space-between' }}>
        {t('bitmapFont.editorTitle')}
        <IconButton aria-label={t('common.close')} disabled={saving} onClick={closeDialog}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent
        sx={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          p: '0 8px !important',
          position: 'relative'
        }}
      >
        <BitmapFontApp
          embeddedProject={project}
          isLoading={!editorReady}
          loadingLabel={t('bitmapFont.editorLoading')}
          onError={reportError}
          onReady={markEditorReady}
          onSave={saveEditor}
          ref={appRef}
          waitingForProject={!project}
        />
      </DialogContent>
      <DialogActions sx={{ borderTop: 1, borderColor: 'divider', px: 3, py: 1.5 }}>
        {error && (
          <Alert severity="error" sx={{ flex: 1, mr: 2 }}>
            {error}
          </Alert>
        )}
        <Button disabled={saving} onClick={closeDialog}>
          {t('common.cancel')}
        </Button>
        <Button disabled={saving || !editorReady} onClick={applyAll}>
          Apply All
        </Button>
        <Button disabled={saving || !editorReady} onClick={saveAndCloseEditor} variant="contained">
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default EditBitmapFontDialog;

import { type FC, useCallback, useEffect, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Typography
} from '@mui/material';

import BitmapFontApp, { type BitmapFontAppHandle } from '../editor/app/app';
import { type BitmapFontDialogProps, useBitmapFontProject } from '../use-bitmap-font-project';

import { createGenerationState, generationReducer } from './reducer';

const GenerateBitmapFontDialog: FC<BitmapFontDialogProps & { version: number }> = ({
  item,
  version,
  onClose,
  onStatusChange
}) => {
  const { t } = useTranslation();
  const [state, dispatch] = useReducer(generationReducer, null, () => createGenerationState(Date.now()));
  const { project, isComplete, error, stage, seconds, progress } = state;
  const projectPath = useBitmapFontProject(item, true, dispatch);
  const generationStarted = useRef(false);
  const appRef = useRef<BitmapFontAppHandle>(null);
  const reportError = useCallback((error: Error) => dispatch({ type: 'error', message: error.message }), []);
  const reportStage = useCallback((stage: string) => dispatch({ type: 'progress', stage }), []);

  useEffect(() => {
    if (isComplete || error) return;
    const timer = window.setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 1000);
    return () => window.clearInterval(timer);
  }, [isComplete, error]);

  const runGeneration = useCallback(() => {
    if (generationStarted.current) return;
    generationStarted.current = true;
    void (async () => {
      try {
        if (!appRef.current || !window.manticore?.saveBitmapFontGeneration)
          throw new Error('Bitmap font generation is unavailable.');
        const { files, jobs } = await appRef.current.generate(item.id, (stage, done, total) => {
          dispatch({ type: 'progress', stage, progress: Math.round((done / total) * 90) });
        });
        let steps = 0;
        const nextStatus = await window.manticore.saveBitmapFontGeneration(
          projectPath,
          item.id,
          version,
          files,
          jobs,
          ({ name, step, total }) => {
            dispatch({
              type: 'progress',
              stage: step === 'complete' ? 'Saving generated files' : `${name} · ${step.toUpperCase()} ready`,
              progress: 23 + Math.round((++steps / (total * 4)) * 72)
            });
          }
        );
        onStatusChange(nextStatus);
        dispatch({ type: 'generated' });
      } catch (error) {
        dispatch({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    })();
  }, [item.id, onStatusChange, projectPath, version]);

  const closeDialog = () => {
    if (isComplete || error) onClose();
  };

  return (
    <Dialog onClose={closeDialog} open fullWidth maxWidth="sm">
      <DialogTitle>{t('bitmapFont.generateTitle')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {stage}
        </Typography>
        <LinearProgress variant={progress > 0 || isComplete ? 'determinate' : 'indeterminate'} value={progress} />
        {!isComplete && !error && (
          <Typography color="text.secondary" variant="caption" sx={{ display: 'block', mt: 1 }}>
            Elapsed: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
            {progress > 0 ? ` · ${progress}%` : ''}
          </Typography>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}

        <Box sx={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
          <BitmapFontApp
            embeddedProject={project}
            onError={reportError}
            onLoadingStage={reportStage}
            onReady={runGeneration}
            ref={appRef}
            strictFonts
            waitingForProject={!project}
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button disabled={!isComplete && !error} onClick={closeDialog}>
          {t('common.close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default GenerateBitmapFontDialog;

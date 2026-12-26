import { type FC, useEffect, useReducer, useState } from 'react';
import { generateSavedFont } from 'src/file/export/generate-saved-font';

import { Alert, DialogContent, LinearProgress, Typography } from '@mui/material';

import { useProjectStructure } from '../../../../../../project-structure-context';

import { type BitmapFontDialogProps, loadBitmapFontProject } from '../../use-bitmap-font-project';

import { createGenerationState, generationReducer } from './reducer';

type Props = Omit<BitmapFontDialogProps, 'onClose'> & {
  version: number;
  onCloseEnabledChange: (enabled: boolean) => void;
};

const GenerationContent: FC<Props> = ({ item, version, onStatusChange, onCloseEnabledChange }) => {
  const { projectPath, childrenIdsByParentId, contentById } = useProjectStructure();
  // Keep the project and version selected when the dialog opened, even if the tree refreshes.
  const [request] = useState(() => ({
    item,
    version,
    structure: { projectPath, childrenIdsByParentId, contentById },
    onStatusChange,
    onCloseEnabledChange
  }));
  const [state, dispatch] = useReducer(generationReducer, null, () => createGenerationState(Date.now()));
  const { isComplete, error, stage, seconds, progress } = state;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const { item, version, structure, onStatusChange, onCloseEnabledChange } = request;
    const { projectPath } = structure;
    const run = async () => {
      if (signal.aborted) return;
      try {
        const { data, fonts } = await loadBitmapFontProject(item, structure, true);
        signal.throwIfAborted();
        if (!data || !window.manticore?.saveBitmapFontGeneration)
          throw new Error('Bitmap font generation is unavailable.');
        const { files, jobs } = await generateSavedFont(item.id, data, fonts, {
          signal,
          onProgress: (stage, done, total) => {
            dispatch({ type: 'progress', stage, progress: Math.round((done / total) * 90) });
          }
        });
        signal.throwIfAborted();
        let steps = 0;
        const nextStatus = await window.manticore.saveBitmapFontGeneration(
          projectPath,
          item.id,
          version,
          files,
          jobs,
          ({ name, step, total }) => {
            if (signal.aborted) return;
            dispatch({
              type: 'progress',
              stage: step === 'complete' ? 'Saving generated files' : `${name} · ${step.toUpperCase()} ready`,
              progress: 23 + Math.round((++steps / (total * 4)) * 72)
            });
          }
        );
        if (signal.aborted) return;
        onStatusChange(nextStatus);
        dispatch({ type: 'generated' });
      } catch (error) {
        if (signal.aborted) return;
        dispatch({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      } finally {
        if (!signal.aborted) onCloseEnabledChange(true);
      }
    };
    // Strict Mode cancels its first effect before the queued job touches the project.
    void Promise.resolve().then(run);
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (isComplete || error !== null) return;
    const timer = window.setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 1000);
    return () => window.clearInterval(timer);
  }, [isComplete, error]);

  return (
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
    </DialogContent>
  );
};

export default GenerationContent;

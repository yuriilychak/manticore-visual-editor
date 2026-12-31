import { generateSavedFont } from '@bitmap-font/export/generate-saved-font';
import { useEffect, useReducer, useState } from 'react';

import { useProjectContent } from '../../../../../../project-structure-context';

import { type BitmapFontDialogProps, loadBitmapFontProject } from '../../bitmap-font-project';

import { createGenerationState, generationReducer } from './reducer';

export function useGenerationContent(
  item: BitmapFontDialogProps['item'],
  version: number,
  onStatusChange: BitmapFontDialogProps['onStatusChange'],
  onCloseEnabledChange: (enabled: boolean) => void
) {
  const { projectPath, childrenIdsByParentId, contentById } = useProjectContent();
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
              stage: step === 'complete' ? 'Saving generated files' : step === 'png' ? `${name} · Encoding WebP` : `${name} · WebP ready`,
              progress: 23 + Math.round((++steps / (total * 3)) * 72)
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

  const progressVariant = progress > 0 || isComplete ? 'determinate' : 'indeterminate';
  const elapsedTime =
    isComplete || error ? null : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return { stage, progress, progressVariant, elapsedTime, error } as const;
}

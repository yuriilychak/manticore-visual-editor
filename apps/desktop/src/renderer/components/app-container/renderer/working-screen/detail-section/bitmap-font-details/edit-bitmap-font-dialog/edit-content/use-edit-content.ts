import { engine, mountEngine } from '@bitmap-font/engine';
import { generationInput } from '@bitmap-font/export/shared-font-family';
import {
  addFont,
  cleanupListeners,
  getExportProjectData,
  glyphStore$,
  initializeProject,
  isInitializing,
  layoutStore$,
  packStyle,
  projectStore$,
  resetStyleStore,
  serializeProject,
  setInitializing,
  setupAutoRunListeners
} from '@bitmap-font/store';
import { MAX_ATLAS_SIZE } from '@bitmap-font/store/atlas-limits';
import { loadGradientPresets } from '@bitmap-font/store/gradient-preset-store';
import { applyAllDrafts } from '@bitmap-font/store/pending-drafts';
import type { DecodedProject } from '@bitmap-font/store/persistence';
import { deserializeProject, initializeImageGlyphSources } from '@bitmap-font/store/persistence';
import type { StoredGlyphLayerCache } from '@snowb/project-core';
import { type MouseEventHandler, useEffect, useLayoutEffect, useReducer, useState } from 'react';

import { useProjectStructure } from '../../../../../../project-structure-context';

import { type BitmapFontDialogProps, loadBitmapFontProject } from '../../bitmap-font-project';

import { editReducer, INITIAL_STATE } from './reducer';

type EditorProject = Awaited<ReturnType<typeof loadBitmapFontProject>>;

async function initializeEditor({ name, fonts, data }: EditorProject, signal: AbortSignal) {
  const session = engine();
  try {
    loadGradientPresets();
    await initializeProject({ name, deferPack: true });
    signal.throwIfAborted();
    resetStyleStore();
    let savedLayerCache: StoredGlyphLayerCache | null = null;
    if (data) {
      const decoded = session.project.open(data) as DecodedProject;
      savedLayerCache = decoded.extensions?.glyphLayerCache ?? null;
      if (decoded.style?.font) decoded.style.font.fonts = [];
      await deserializeProject(decoded);
      signal.throwIfAborted();
      await initializeImageGlyphSources();
    }
    for (const { id, name: fontName, buffer } of fonts) {
      signal.throwIfAborted();
      try {
        await addFont(buffer, { name: fontName, index: id });
      } catch (error) {
        console.error(`Failed to load bitmap font source ${fontName}:`, error);
      }
    }
    signal.throwIfAborted();
    session.reset(savedLayerCache);
    await packStyle();
    signal.throwIfAborted();
    setupAutoRunListeners();
    setInitializing(false);
  } catch (error) {
    // Never replace a saved project with a blank editor after a load failure.
    if (signal.aborted || data) throw error;
    await initializeProject();
  }
}

async function saveEditor(projectPath: string, id: number) {
  if (!window.manticore?.saveBitmapFontData) throw new Error('Bitmap font saving is unavailable.');
  if (
    isInitializing() ||
    glyphStore$.packing.isPacking.get() ||
    glyphStore$.packing.isRenderingGlyphs.get() ||
    glyphStore$.packing.packFailed.get() ||
    layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE
  ) {
    throw new Error('Wait for atlas packing to finish before saving.');
  }
  const project = serializeProject();
  const exported = getExportProjectData();
  const { size, sizeRange } = exported.outputFont!;
  const session = engine();
  const sizes = await session.mipSizes(size, sizeRange![0], sizeRange![1]);
  const groups = projectStore$.glyphGroups.get();
  const encoded = await session.project.save(project, generationInput(exported, sizes, groups));
  const images = project.glyphImages.flatMap((glyph) =>
    glyph.buffer && glyph.buffer.length > 0 ? [{ fileName: glyph.fileName || 'image', buffer: glyph.buffer }] : []
  );
  await window.manticore.saveBitmapFontData(projectPath, id, encoded, images);
  return window.manticore.loadBitmapFontStatus?.(projectPath, id);
}

export function useEditContent(
  item: BitmapFontDialogProps['item'],
  onClose: BitmapFontDialogProps['onClose'],
  onStatusChange: BitmapFontDialogProps['onStatusChange'],
  onLoadingChange: (loading: boolean) => void
) {
  const { projectPath, childrenIdsByParentId, contentById } = useProjectStructure();
  // A tree refresh must not reload the project over unsaved edits.
  const [request] = useState(() => ({ item, structure: { projectPath, childrenIdsByParentId, contentById } }));
  const [{ phase, error }, dispatch] = useReducer(editReducer, INITIAL_STATE);
  const isReady = phase === 'ready';
  const isLoading = phase === 'loading' || phase === 'saving';

  useLayoutEffect(() => {
    onLoadingChange(isLoading);
  }, [isLoading, onLoadingChange]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let dispose: (() => void) | undefined;
    const cleanup = () => {
      if (!dispose) return;
      cleanupListeners();
      dispose();
      dispose = undefined;
    };

    const open = async () => {
      try {
        const project = await loadBitmapFontProject(request.item, request.structure, false);
        if (signal.aborted) return;
        dispose = mountEngine();
        await initializeEditor(project, signal);
        if (!signal.aborted) dispatch({ type: 'ready' });
      } catch (error) {
        if (signal.aborted) return;
        cleanup();
        dispatch({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    };
    void open();
    return () => {
      controller.abort();
      cleanup();
    };
  }, [request]);

  const saveAndCloseEditor = async () => {
    if (!isReady) return;
    dispatch({ type: 'save' });
    try {
      const status = await saveEditor(request.structure.projectPath, request.item.id);
      if (status) onStatusChange(status);
      dispatch({ type: 'ready' });
      onClose();
    } catch (error) {
      dispatch({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not save bitmap font settings.'
      });
    }
  };

  const handleActionClick: MouseEventHandler<HTMLButtonElement> = ({ currentTarget }) => {
    switch (currentTarget.id) {
      case 'cancel':
        onClose();
        break;
      case 'applyAll':
        applyAllDrafts();
        break;
      case 'save':
        void saveAndCloseEditor();
        break;
    }
  };

  return {
    isReady,
    isLoading,
    phase,
    error,
    handleActionClick
  };
}

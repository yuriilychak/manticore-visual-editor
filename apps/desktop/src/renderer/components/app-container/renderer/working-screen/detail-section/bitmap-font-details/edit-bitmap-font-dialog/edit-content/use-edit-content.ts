import { engine, mountEngine } from '@bitmap-font/engine';
import { GenerationInput } from '@bitmap-font/export/generation-input';
import {
  addFont,
  addGlyphGroup,
  cleanupListeners,
  getExportProjectData,
  glyphStore$,
  initializeProject,
  isInitializing,
  layoutStore$,
  MAX_ADDITIONAL_CHARSETS,
  packStyle,
  projectStore$,
  removeGlyphGroup,
  resetStyleStore,
  serializeProject,
  setInitializing,
  setupAutoRunListeners,
  styleStore$
} from '@bitmap-font/store';
import { MAX_ATLAS_SIZE } from '@bitmap-font/store/atlas-limits';
import { readEffects } from '@bitmap-font/store/effect-drafts';
import { applyFontDraft, readFontDraft } from '@bitmap-font/store/font-draft';
import { isGlyphRenderPending } from '@bitmap-font/store/packing-state';
import { applyAllDrafts } from '@bitmap-font/store/pending-drafts';
import type { DecodedProject } from '@bitmap-font/store/persistence';
import { deserializeProject, initializeImageGlyphSources } from '@bitmap-font/store/persistence';
import { useSelector } from '@legendapp/state/react';
import type { StoredGlyphLayerCache } from '@snowb/project-core';
import { t } from 'i18next';
import { type MouseEventHandler, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useState } from 'react';

import { useProjectStructure } from '../../../../../../project-structure-context';

import { type BitmapFontDialogProps, loadBitmapFontProject } from '../../bitmap-font-project';

import { editReducer, INITIAL_STATE } from './reducer';
import type { FontFieldChange, GlyphsProps } from './types';
import { useEffectConfigs } from './use-effect-configs';

type EditorProject = Awaited<ReturnType<typeof loadBitmapFontProject>>;

async function initializeEditor({ name, fonts, data }: EditorProject, signal: AbortSignal) {
  const session = engine();
  try {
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

function isApplyingChanges() {
  const packing = glyphStore$.packing;
  return isGlyphRenderPending(packing) || packing.isPacking.get();
}

async function saveEditor(projectPath: string, id: number) {
  if (!window.manticore?.saveBitmapFontData) throw new Error(t('bitmapFont.saveUnavailable'));
  if (
    isInitializing() ||
    isApplyingChanges() ||
    glyphStore$.packing.packFailed.get() ||
    layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE
  ) {
    throw new Error(t('bitmapFont.waitForPacking'));
  }
  const project = serializeProject();
  const exported = getExportProjectData();
  const { size, sizeRange } = exported.outputFont!;
  const session = engine();
  const sizes = await session.mipSizes(size, sizeRange![0], sizeRange![1]);
  const groups = projectStore$.glyphGroups.get();
  const encoded = await session.project.save(project, new GenerationInput(exported, sizes, groups));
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
  const fonts = useSelector(() => styleStore$.style.font.fonts.get());
  const { xAdvance, xOffset, yOffset } = useSelector(() => styleStore$.globalAdjustMetric.get());
  const globalMetric = useMemo(
    () => ({
      value: { xAdvance, xOffset, yOffset },
      onChange(value: number, id: 'xAdvance' | 'xOffset' | 'yOffset') {
        styleStore$.globalAdjustMetric[id].set(value);
      }
    }),
    [xAdvance, xOffset, yOffset]
  );
  const groups = useSelector(() => projectStore$.glyphGroups.get());
  const names = useMemo(() => groups.map((group) => group.name), [groups]);
  const atCharsetLimit = names.filter((name) => name !== 'Latin').length >= MAX_ADDITIONAL_CHARSETS;
  const [state, dispatch] = useReducer(editReducer, INITIAL_STATE);
  const { phase, error, fontDraft, effects, workspace, focusGroup, groupDrafts, imageDrafts } = state;
  const effectConfigs = useEffectConfigs(effects, dispatch);
  const isApplying = useSelector(isApplyingChanges);
  const isReady = phase === 'ready' && !isApplying;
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
        if (!signal.aborted) dispatch({ type: 'loaded', fontDraft: readFontDraft(), effects: readEffects() });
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
        message: error instanceof Error ? error.message : t('bitmapFont.saveError')
      });
    }
  };

  const handleFontChange = useCallback((...change: FontFieldChange) => {
    dispatch({ type: 'changeFont', change });
  }, []);

  const handleFontApply = useCallback(() => {
    if (!fontDraft?.dirty) return;
    applyFontDraft(fontDraft);
    dispatch({ type: 'applyFont' });
  }, [fontDraft]);

  const fontConfig = useMemo(
    () => fontDraft && { draft: fontDraft, font: fonts[0], onChange: handleFontChange, onApply: handleFontApply },
    [fontDraft, fonts, handleFontChange, handleFontApply]
  );
  const glyphs = useMemo<GlyphsProps>(() => {
    const getOptionDisabled = () => atCharsetLimit;

    const handleCharsetsChange: GlyphsProps['onChange'] = (_event, selected) => {
      for (const name of names) {
        if (name !== 'Latin' && !selected.includes(name)) {
          removeGlyphGroup(name);
          dispatch({ type: 'clearGroup', name });
        }
      }
      let remaining =
        MAX_ADDITIONAL_CHARSETS - names.filter((name) => name !== 'Latin' && selected.includes(name)).length;
      for (const name of selected) {
        const trimmed = name.trim();
        if (!trimmed || names.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) continue;
        if (remaining <= 0) break;
        addGlyphGroup(trimmed);
        dispatch({ type: 'focusGroup', name: trimmed });
        remaining--;
      }
    };

    return {
      drafts: groupDrafts,
      dispatch,
      groups,
      names,
      fonts,
      atCharsetLimit,
      focusGroup,
      getOptionDisabled,
      onChange: handleCharsetsChange
    };
  }, [groupDrafts, groups, names, fonts, atCharsetLimit, focusGroup]);

  const handleActionClick: MouseEventHandler<HTMLButtonElement> = ({ currentTarget }) => {
    switch (currentTarget.id) {
      case 'cancel':
        onClose();
        break;
      case 'applyAll':
        applyAllDrafts(state, dispatch);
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
    effectConfigs,
    imageDrafts,
    dispatch,
    workspace,
    fontConfig,
    globalMetric,
    glyphs,
    handleActionClick
  };
}

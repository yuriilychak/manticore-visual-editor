import type { ProjectSpritesheets } from '@manticore/project/types';
import { type DragEventHandler, type MouseEventHandler, useCallback, useEffect, useMemo, useReducer, useState } from 'react';

import { useProjectContent } from '../../../../../project-structure-context';

import { loadMaxFrameSize } from './animation-settings-section/helpers';
import { getAtlasImages } from './helpers';
import {
  configureSpritesheetsDialogReducer,
  createInitialState
} from './reducer';
import type { SpriteCategory } from './types';

type UseConfigureSpritesheetsDialogContentOptions = {
  atlasId: number;
  onClose: () => void;
};

export const useConfigureSpritesheetsDialogContent = ({
  atlasId,
  onClose
}: UseConfigureSpritesheetsDialogContentOptions) => {
  const { childrenIdsByParentId, contentById, projectPath } = useProjectContent();
  const images = useMemo(
    () => getAtlasImages(atlasId, childrenIdsByParentId, contentById),
    [atlasId, childrenIdsByParentId, contentById]
  );
  const [state, dispatch] = useReducer(
    configureSpritesheetsDialogReducer,
    Boolean(window.manticore?.loadSpritesheets),
    createInitialState
  );
  const {
    characters,
    checkedIds,
    editingSpriteCategory,
    isLoading,
    isSaving,
    search,
    selectedSpriteIds,
    spriteCategories,
    spriteCategoryInputs
  } = state;
  const [loadedPath, setLoadedPath] = useState<string>();
  const [failure, setFailure] = useState<'load' | 'save'>();
  const canSave = loadedPath === projectPath && !isLoading && !isSaving && Boolean(window.manticore?.saveSpritesheets);
  const setSaving = useCallback((saving: boolean) => dispatch({ payload: saving, type: 'saving-changed' }), []);
  const setSearch = useCallback((nextSearch: string) => dispatch({ payload: nextSearch, type: 'search-changed' }), []);

  useEffect(() => {
    if (!window.manticore?.loadSpritesheets) return;
    let active = true;
    void window.manticore
      .loadSpritesheets(projectPath)
      .then(({ characters }) => {
        if (!active) return;
        if (!characters || typeof characters !== 'object' || Array.isArray(characters)) throw new Error('Invalid spritesheets');
        dispatch({ payload: { characters }, type: 'spritesheets-loaded' });
        setFailure(undefined);
        setLoadedPath(projectPath);
      })
      .catch(() => {
        if (active) setFailure('load');
      })
      .finally(() => {
        if (active) dispatch({ payload: false, type: 'loading-changed' });
      });
    return () => {
      active = false;
    };
  }, [projectPath]);

  const selectedCharacter = spriteCategories.character ? characters[spriteCategories.character] : undefined;
  const selectedSkin =
    selectedCharacter && spriteCategories.skin ? selectedCharacter.skins[spriteCategories.skin] : undefined;
  const selectedAnimation =
    selectedSkin && spriteCategories.animation ? selectedSkin.animations[spriteCategories.animation] : undefined;
  const orderedSpriteIds = useMemo(
    () => selectedAnimation?.frames.map((frame) => frame.spriteId) ?? [],
    [selectedAnimation]
  );
  const visibleImages = useMemo(
    () => images.filter(({ name }) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())),
    [images, search]
  );
  const checkedIdSet = useMemo(() => new Set(checkedIds), [checkedIds]);

  const toggleImage = useCallback(
    (id: number, checked: boolean) =>
      dispatch({ payload: { checked, id }, type: 'image-check-toggled' }),
    [dispatch]
  );
  const selectSpriteCategory = useCallback(
    (category: SpriteCategory, value: string | null) => {
      dispatch({ payload: { category, value }, type: 'sprite-category-selected' });
    },
    [dispatch]
  );
  const updateSpriteCategoryInput = useCallback(
    (category: SpriteCategory, value: string) => {
      dispatch({ payload: { category, value }, type: 'category-input-updated' });
    },
    [dispatch]
  );
  const editSpriteCategory = useCallback(
    (category: SpriteCategory) => {
      const value = spriteCategories[category];
      if (!value) return;
      dispatch({ payload: { category }, type: 'category-edit-started' });
    },
    [dispatch, spriteCategories]
  );
  const cancelSpriteCategoryEdit = useCallback(
    (category: SpriteCategory) => {
      dispatch({ payload: { category }, type: 'category-edit-cancelled' });
    },
    [dispatch]
  );
  const renameSpriteCategory = useCallback(
    (category: SpriteCategory, value: string) => {
      const currentName = spriteCategories[category];
      const nextName = value.trim();
      if (!currentName || !nextName || currentName === nextName) return;
      dispatch({ payload: { category, currentName, nextName }, type: 'category-renamed' });
    },
    [dispatch, spriteCategories]
  );
  const updateSetting = useCallback(
    (id: string, value: number, frameId: number) => dispatch({ payload: { frameId, id, value }, type: 'setting-updated' }),
    [dispatch]
  );
  const frames = selectedAnimation?.frames;
  const needsSize = !selectedCharacter?.width || !selectedCharacter.height;
  useEffect(() => {
    if (!needsSize || !frames?.length) return;
    const controller = new AbortController();
    void loadMaxFrameSize(projectPath, frames, controller.signal)
      .then((size) => {
        if (!controller.signal.aborted && size) dispatch({ type: 'character-size-initialized', payload: size });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [frames, needsSize, projectPath]);
  const moveSelected = useCallback(() => {
    dispatch({ type: 'checked-sprites-added' });
  }, [dispatch]);
  const selectSprite = useCallback(
    (id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => {
      dispatch({
        payload: {
          addToSelection: event.ctrlKey || event.metaKey,
          id,
          selectRange: event.shiftKey
        },
        type: 'sprite-selected'
      });
    },
    [dispatch]
  );
  const startSpriteDrag = useCallback(
    (id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => {
      dispatch({ payload: { id }, type: 'sprite-drag-started' });
      event.dataTransfer.effectAllowed = 'move';
    },
    [dispatch]
  );
  const dropSprite = useCallback(
    (targetId: number) => {
      dispatch({ payload: { targetId }, type: 'sprite-dropped' });
    },
    [dispatch]
  );
  const removeSprite = useCallback(
    (id: number) => {
      dispatch({ payload: { id }, type: 'sprite-removed' });
    },
    [dispatch]
  );
  const moveSelectedSprites = useCallback(
    (direction: -1 | 1) => {
      dispatch({ payload: { direction }, type: 'selected-sprites-moved' });
    },
    [dispatch]
  );
  const canMoveSelectedUp = orderedSpriteIds.some(
    (id, index) => index > 0 && selectedSpriteIds.has(id) && !selectedSpriteIds.has(orderedSpriteIds[index - 1]!)
  );
  const canMoveSelectedDown = orderedSpriteIds.some(
    (id, index) =>
      index < orderedSpriteIds.length - 1 &&
      selectedSpriteIds.has(id) &&
      !selectedSpriteIds.has(orderedSpriteIds[index + 1]!)
  );
  const saveSpritesheets = useCallback(async () => {
    if (!canSave || !window.manticore?.saveSpritesheets) return;
    setSaving(true);
    try {
      const spritesheets: ProjectSpritesheets = { characters };
      await window.manticore.saveSpritesheets(projectPath, spritesheets);
      onClose();
    } catch {
      setFailure('save');
    } finally {
      setSaving(false);
    }
  }, [canSave, characters, onClose, projectPath, setSaving]);

  return {
    canSave,
    failure,
    checkedIds,
    checkedIdSet,
    canMoveSelectedDown,
    canMoveSelectedUp,
    cancelSpriteCategoryEdit,
    characters,
    contentById,
    dropSprite,
    editSpriteCategory,
    editingSpriteCategory,
    isLoading,
    isSaving,
    moveSelected,
    moveSelectedSprites,
    projectPath,
    removeSprite,
    renameSpriteCategory,
    saveSpritesheets,
    search,
    selectedAnimation,
    selectedCharacter,
    selectedSkin,
    selectedSpriteIds,
    selectSprite,
    selectSpriteCategory,
    setSearch,
    spriteCategories,
    spriteCategoryInputs,
    startSpriteDrag,
    toggleImage,
    updateSetting,
    updateSpriteCategoryInput,
    visibleImages,
    orderedSpriteIds
  };
};

import type { ProjectSpritesheets } from '@manticore/project/types';
import { type DragEventHandler, type MouseEventHandler, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Box, Button, DialogActions, DialogContent } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';
import { ProjectItemId } from '../../../../../constants';
import { useProjectStructure } from '../../../../../ProjectStructureContext';

import AnimationSettingsSection from './AnimationSettingsSection';
import AtlasImagesSection from './AtlasImagesSection';
import SelectedSpritesSection from './SelectedSpritesSection';
import SpriteActionsSection from './SpriteActionsSection';
import SpriteCategorySelect from './SpriteCategorySelect';
import type { AnimationData, CharacterData, Characters, SpriteCategory } from './types';
import { getAtlasImages, getInitialSpriteCategories, getNextId, createCharacter } from './helpers';
import { DEFAULT_ANIMATION, DEFAULT_SKIN, CONFIGURE_SPRITESHEETS_CONTENT_LOCALE_KEYS } from './constants';


type ConfigureSpritesheetsDialogContentProps = {
  atlasId: number;
  cancelLabel: string;
  onClose: () => void;
  saveLabel: string;
};

const ConfigureSpritesheetsDialogContent = ({
  atlasId,
  cancelLabel,
  onClose,
  saveLabel
}: ConfigureSpritesheetsDialogContentProps) => {
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  const images = useMemo(
    () => getAtlasImages(atlasId, childrenIdsByParentId, contentById),
    [atlasId, childrenIdsByParentId, contentById]
  );
  const [checkedIds, setCheckedIds] = useState<readonly number[]>([]);
  const [characters, setCharacters] = useState<Characters>({});
  const [isLoading, setLoading] = useState(Boolean(window.manticore?.loadSpritesheets));
  const [isSaving, setSaving] = useState(false);
  const [selectedSpriteIds, setSelectedSpriteIds] = useState<ReadonlySet<number>>(new Set());
  const [spriteCategories, setSpriteCategories] = useState<Record<SpriteCategory, string | null>>({
    animation: null,
    character: null,
    skin: null
  });
  const [spriteCategoryInputs, setSpriteCategoryInputs] = useState<Record<SpriteCategory, string>>({
    animation: '',
    character: '',
    skin: ''
  });
  const [editingSpriteCategory, setEditingSpriteCategory] = useState<SpriteCategory | null>(null);
  const [search, setSearch] = useState('');
  const selectedSpriteAnchor = useRef<number | null>(null);
  const selectedSpriteIdsRef = useRef<ReadonlySet<number>>(new Set());
  const orderedSpriteIdsRef = useRef<readonly number[]>([]);
  const draggedSpriteIds = useRef<readonly number[]>([]);
  useEffect(() => {
    if (!window.manticore?.loadSpritesheets) return;
    let active = true;
    void window.manticore
      .loadSpritesheets(projectPath)
      .then(({ characters }) => {
        if (!active) return;
        const categories = getInitialSpriteCategories(characters);
        setCharacters(characters);
        setSpriteCategories(categories);
        setSpriteCategoryInputs({
          animation: categories.animation ?? '',
          character: categories.character ?? '',
          skin: categories.skin ?? ''
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectPath]);
  useEffect(() => {
    selectedSpriteIdsRef.current = selectedSpriteIds;
  }, [selectedSpriteIds]);
  const selectedCharacter = spriteCategories.character ? characters[spriteCategories.character] : undefined;
  const selectedSkin =
    selectedCharacter && spriteCategories.skin ? selectedCharacter.skins[spriteCategories.skin] : undefined;
  const selectedAnimation =
    selectedSkin && spriteCategories.animation ? selectedSkin.animations[spriteCategories.animation] : undefined;
  const orderedSpriteIds = selectedAnimation?.frames.map((frame) => frame.spriteId) ?? [];
  useEffect(() => {
    orderedSpriteIdsRef.current = orderedSpriteIds;
  }, [orderedSpriteIds]);
  const visibleImages = useMemo(
    () => images.filter(({ name }) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())),
    [images, search]
  );
  const checkedIdSet = useMemo(() => new Set(checkedIds), [checkedIds]);

  const toggleImage = useCallback(
    (id: number, checked: boolean) =>
      setCheckedIds((current) => (checked ? current.concat(id) : current.filter((currentId) => currentId !== id))),
    []
  );
  const updateSpriteCategory = useCallback(
    (category: SpriteCategory, value: string | null) => {
      const nextValue = value?.trim() || null;
      if (!nextValue) {
        setSpriteCategories((current) => ({ ...current, [category]: null }));
        return;
      }

      if (category === 'character') {
        setCharacters((current) =>
          current[nextValue] ? current : { ...current, [nextValue]: createCharacter(getNextId(current)) }
        );
        const character = characters[nextValue];
        const skinName = character && Object.keys(character.skins)[0] ? Object.keys(character.skins)[0]! : DEFAULT_SKIN;
        const animationName =
          character?.skins[skinName] && Object.keys(character.skins[skinName].animations)[0]
            ? Object.keys(character.skins[skinName].animations)[0]!
            : DEFAULT_ANIMATION;
        setSpriteCategories({ animation: animationName, character: nextValue, skin: skinName });
        setSpriteCategoryInputs({ animation: animationName, character: nextValue, skin: skinName });
        setSelectedSpriteIds(new Set());
        selectedSpriteAnchor.current = null;
        return;
      }

      const characterName = spriteCategories.character;
      if (!characterName) return;
      if (category === 'skin') {
        setCharacters((current) => {
          const character = current[characterName];
          if (!character || character.skins[nextValue]) return current;
          const animationNames = Object.keys(
            Object.values(character.skins)[0]?.animations ?? { [DEFAULT_ANIMATION]: undefined }
          );
          const id = getNextId(current);
          const animations = Object.fromEntries(
            animationNames.map((name, index) => [
              name,
              { fps: 30, frames: [], id: id + index + 1, offsetX: 0, offsetY: 0 }
            ])
          );
          return {
            ...current,
            [characterName]: { ...character, skins: { ...character.skins, [nextValue]: { animations, id } } }
          };
        });
        const animationName = selectedAnimation ? spriteCategories.animation! : DEFAULT_ANIMATION;
        setSpriteCategories({ animation: animationName, character: characterName, skin: nextValue });
        setSpriteCategoryInputs({ animation: animationName, character: characterName, skin: nextValue });
      } else {
        setCharacters((current) => {
          const character = current[characterName];
          if (!character || Object.values(character.skins).some((skin) => skin.animations[nextValue])) return current;
          let id = getNextId(current);
          const skins = Object.fromEntries(
            Object.entries(character.skins).map(([skinName, skin]) => {
              const animation = { fps: 30, frames: [], id: id++, offsetX: 0, offsetY: 0 };
              return [skinName, { ...skin, animations: { ...skin.animations, [nextValue]: animation } }];
            })
          );
          return { ...current, [characterName]: { ...character, skins } };
        });
        setSpriteCategories((current) => ({ ...current, animation: nextValue }));
        setSpriteCategoryInputs((current) => ({ ...current, animation: nextValue }));
      }
      setSelectedSpriteIds(new Set());
      selectedSpriteAnchor.current = null;
    },
    [characters, selectedAnimation, spriteCategories.animation, spriteCategories.character]
  );
  const selectSpriteCategory = useCallback(
    (category: SpriteCategory, value: string | null) => {
      updateSpriteCategory(category, value);
      setSpriteCategoryInputs((current) => ({ ...current, [category]: value ?? '' }));
      setEditingSpriteCategory(null);
    },
    [updateSpriteCategory]
  );
  const updateSpriteCategoryInput = useCallback((category: SpriteCategory, value: string) => {
    setSpriteCategoryInputs((current) => ({ ...current, [category]: value }));
  }, []);
  const editSpriteCategory = useCallback(
    (category: SpriteCategory) => {
      const value = spriteCategories[category];
      if (!value) return;
      setSpriteCategoryInputs((current) => ({ ...current, [category]: value }));
      setEditingSpriteCategory(category);
    },
    [spriteCategories]
  );
  const cancelSpriteCategoryEdit = useCallback(
    (category: SpriteCategory) => {
      setSpriteCategoryInputs((current) => ({ ...current, [category]: spriteCategories[category] ?? '' }));
      setEditingSpriteCategory(null);
    },
    [spriteCategories]
  );
  const renameSpriteCategory = useCallback(
    (category: SpriteCategory, value: string) => {
      const nextValue = value.trim();
      const currentValue = spriteCategories[category];
      if (!currentValue || !nextValue || nextValue === currentValue) return;

      if (category === 'character') {
        if (characters[nextValue]) return;
        setCharacters((current) => {
          if (!current[currentValue] || current[nextValue]) return current;
          const { [currentValue]: character, ...remaining } = current;
          return { ...remaining, [nextValue]: character };
        });
        setSpriteCategories((current) => ({ ...current, character: nextValue }));
        setSpriteCategoryInputs((current) => ({ ...current, character: nextValue }));
        setEditingSpriteCategory(null);
        return;
      }

      const characterName = spriteCategories.character;
      if (!characterName) return;
      if (category === 'skin') {
        if (selectedCharacter?.skins[nextValue]) return;
        setCharacters((current) => {
          const character = current[characterName];
          if (!character?.skins[currentValue] || character.skins[nextValue]) return current;
          const { [currentValue]: skin, ...remainingSkins } = character.skins;
          return { ...current, [characterName]: { ...character, skins: { ...remainingSkins, [nextValue]: skin } } };
        });
        setSpriteCategories((current) => ({ ...current, skin: nextValue }));
        setSpriteCategoryInputs((current) => ({ ...current, skin: nextValue }));
        setEditingSpriteCategory(null);
        return;
      }

      if (Object.values(selectedCharacter?.skins ?? {}).some((skin) => skin.animations[nextValue])) return;
      setCharacters((current) => {
        const character = current[characterName];
        if (!character || Object.values(character.skins).some((skin) => skin.animations[nextValue])) return current;
        const skins = Object.fromEntries(
          Object.entries(character.skins).map(([skinName, skin]) => {
            const { [currentValue]: animation, ...remainingAnimations } = skin.animations;
            return [
              skinName,
              animation ? { ...skin, animations: { ...remainingAnimations, [nextValue]: animation } } : skin
            ];
          })
        );
        return { ...current, [characterName]: { ...character, skins } };
      });
      setSpriteCategories((current) => ({ ...current, animation: nextValue }));
      setSpriteCategoryInputs((current) => ({ ...current, animation: nextValue }));
      setEditingSpriteCategory(null);
    },
    [characters, selectedCharacter, spriteCategories]
  );
  const updateSelectedAnimation = useCallback(
    (update: (animation: AnimationData) => AnimationData) => {
      const { animation, character, skin } = spriteCategories;
      if (!animation || !character || !skin) return;
      setCharacters((current) => {
        const selectedCharacter = current[character];
        const selectedSkin = selectedCharacter?.skins[skin];
        const selectedAnimation = selectedSkin?.animations[animation];
        if (!selectedCharacter || !selectedSkin || !selectedAnimation) return current;
        return {
          ...current,
          [character]: {
            ...selectedCharacter,
            skins: {
              ...selectedCharacter.skins,
              [skin]: {
                ...selectedSkin,
                animations: { ...selectedSkin.animations, [animation]: update(selectedAnimation) }
              }
            }
          }
        };
      });
    },
    [spriteCategories]
  );
  const updateSelectedCharacter = useCallback(
    (update: (character: CharacterData) => CharacterData) => {
      const characterName = spriteCategories.character;
      if (!characterName) return;
      setCharacters((current) => {
        const character = current[characterName];
        return character ? { ...current, [characterName]: update(character) } : current;
      });
    },
    [spriteCategories.character]
  );
  const updateSetting = useCallback(
    (id: string, value: number, frameId: number) => {
      if (id === 'width' || id === 'height') {
        updateSelectedCharacter((character) => ({ ...character, [id]: Math.max(1, Math.min(65535, value)) }));
      } else if (frameId !== ProjectItemId.Empty && (id === 'frameOffsetX' || id === 'frameOffsetY')) {
        const offset = Math.max(-32768, Math.min(32767, value));
        updateSelectedAnimation((animation) => ({
          ...animation,
          frames: animation.frames.map((frame) =>
            frame.id === frameId ? { ...frame, [id === 'frameOffsetX' ? 'offsetX' : 'offsetY']: offset } : frame
          )
        }));
      } else if (id === 'fps') {
        updateSelectedAnimation((animation) => ({ ...animation, fps: Math.max(1, Math.min(65535, value)) }));
      } else if (id === 'animationOffsetX' || id === 'animationOffsetY') {
        updateSelectedAnimation((animation) => ({
          ...animation,
          [id === 'animationOffsetX' ? 'offsetX' : 'offsetY']: Math.max(-32768, Math.min(32767, value))
        }));
      }
    },
    [updateSelectedAnimation, updateSelectedCharacter]
  );
  const initializeCharacterSize = useCallback(
    (width: number, height: number) => {
      updateSelectedCharacter((character) => ({
        ...character,
        height: character.height || Math.min(65535, height),
        width: character.width || Math.min(65535, width)
      }));
    },
    [updateSelectedCharacter]
  );
  const moveSelected = useCallback(() => {
    updateSelectedAnimation((animation) => {
      let frameId = getNextId(characters);
      return {
        ...animation,
        frames: animation.frames.concat(
          checkedIds
            .filter((id) => !animation.frames.some((frame) => frame.spriteId === id))
            .map((spriteId) => ({
              id: frameId++,
              offsetX: 0,
              offsetY: 0,
              spriteId
            }))
        )
      };
    });
    setCheckedIds([]);
  }, [characters, checkedIds, updateSelectedAnimation]);
  const selectSprite = useCallback((id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => {
    const orderedIds = orderedSpriteIdsRef.current;
    const currentIndex = orderedIds.indexOf(id);
    if (currentIndex < 0) return;

    if (event.shiftKey && selectedSpriteAnchor.current != null) {
      const anchorIndex = orderedIds.indexOf(selectedSpriteAnchor.current);
      if (anchorIndex >= 0) {
        const range = orderedIds.slice(Math.min(anchorIndex, currentIndex), Math.max(anchorIndex, currentIndex) + 1);
        setSelectedSpriteIds((current) => {
          const next = event.ctrlKey || event.metaKey ? new Set([...current, ...range]) : new Set(range);
          selectedSpriteIdsRef.current = next;
          return next;
        });
        return;
      }
    }

    selectedSpriteAnchor.current = id;
    setSelectedSpriteIds((current) => {
      if (!(event.ctrlKey || event.metaKey)) {
        const next = new Set([id]);
        selectedSpriteIdsRef.current = next;
        return next;
      }
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      selectedSpriteIdsRef.current = next;
      return next;
    });
  }, []);
  const startSpriteDrag = useCallback((id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => {
    const selectedIds = selectedSpriteIdsRef.current;
    const ids = selectedIds.has(id) ? [...selectedIds] : [id];
    draggedSpriteIds.current = ids;
    event.dataTransfer.effectAllowed = 'move';
    if (!selectedIds.has(id)) {
      selectedSpriteAnchor.current = id;
      const next = new Set(ids);
      selectedSpriteIdsRef.current = next;
      setSelectedSpriteIds(next);
    }
  }, []);
  const dropSprite = useCallback(
    (targetId: number) => {
      const draggedIdSet = new Set(draggedSpriteIds.current);
      if (draggedIdSet.has(targetId)) return;
      updateSelectedAnimation((animation) => {
        const dragged = animation.frames.filter((frame) => draggedIdSet.has(frame.spriteId));
        const remaining = animation.frames.filter((frame) => !draggedIdSet.has(frame.spriteId));
        const targetIndex = remaining.findIndex((frame) => frame.spriteId === targetId);
        return targetIndex < 0
          ? animation
          : { ...animation, frames: [...remaining.slice(0, targetIndex), ...dragged, ...remaining.slice(targetIndex)] };
      });
      draggedSpriteIds.current = [];
    },
    [updateSelectedAnimation]
  );
  const removeSprite = useCallback(
    (id: number) => {
      updateSelectedAnimation((animation) => ({
        ...animation,
        frames: animation.frames.filter((frame) => frame.spriteId !== id)
      }));
      setSelectedSpriteIds((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        selectedSpriteIdsRef.current = next;
        return next;
      });
      if (selectedSpriteAnchor.current === id) selectedSpriteAnchor.current = null;
    },
    [updateSelectedAnimation]
  );
  const moveSelectedSprites = useCallback(
    (direction: -1 | 1) => {
      const selectedIds = selectedSpriteIdsRef.current;
      updateSelectedAnimation((animation) => {
        const next = [...animation.frames];
        if (direction < 0) {
          for (let index = 1; index < next.length; index++) {
            if (selectedIds.has(next[index]!.spriteId) && !selectedIds.has(next[index - 1]!.spriteId))
              [next[index], next[index - 1]] = [next[index - 1]!, next[index]!];
          }
        } else {
          for (let index = next.length - 2; index >= 0; index--) {
            if (selectedIds.has(next[index]!.spriteId) && !selectedIds.has(next[index + 1]!.spriteId))
              [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
          }
        }
        return { ...animation, frames: next };
      });
    },
    [updateSelectedAnimation]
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
    if (!window.manticore?.saveSpritesheets) return;
    setSaving(true);
    try {
      const spritesheets: ProjectSpritesheets = { characters };
      await window.manticore.saveSpritesheets(projectPath, spritesheets);
      onClose();
    } finally {
      setSaving(false);
    }
  }, [characters, onClose, projectPath]);

  return (
    <>
      <DialogContent sx={{ overflowY: 'visible' }}>
        <Box display="flex" flexDirection="column" gap={1}>
          <Box display="flex" gap={1} sx={{ flexDirection: { xs: 'column', md: 'row' }, width: '100%' }}>
            {(['character', 'skin', 'animation'] as const).map((category) => (
              <SpriteCategorySelect
                category={category}
                disabled={category !== 'character' && !selectedCharacter}
                editing={editingSpriteCategory === category}
                inputValue={spriteCategoryInputs[category]}
                key={category}
                onCancelEdit={cancelSpriteCategoryEdit}
                onEdit={editSpriteCategory}
                onInputChange={updateSpriteCategoryInput}
                onSaveEdit={renameSpriteCategory}
                onValueChange={selectSpriteCategory}
                options={
                  category === 'character'
                    ? Object.keys(characters)
                    : category === 'skin'
                      ? Object.keys(selectedCharacter?.skins ?? {})
                      : Object.keys(selectedSkin?.animations ?? {})
                }
                value={spriteCategories[category]}
              />
            ))}
          </Box>
          <Box
            alignItems="stretch"
            aria-disabled={!selectedAnimation}
            display="flex"
            rowGap={2}
            sx={{
              flexDirection: { xs: 'column', md: 'row' },
              opacity: selectedAnimation ? 1 : 0.5,
              pointerEvents: selectedAnimation ? 'auto' : 'none'
            }}
          >
            <AtlasImagesSection
              checkedIds={checkedIdSet}
              images={visibleImages}
              onCheckedChange={toggleImage}
              onSearchChange={setSearch}
              projectPath={projectPath}
              search={search}
            />
            <SpriteActionsSection
              canMoveDown={canMoveSelectedDown}
              canMoveUp={canMoveSelectedUp}
              hasCheckedImages={Boolean(checkedIds.length)}
              onAddSprites={moveSelected}
              onMoveSprites={moveSelectedSprites}
            />
            <SelectedSpritesSection
              contentById={contentById}
              onDragStart={startSpriteDrag}
              onDrop={dropSprite}
              onRemove={removeSprite}
              onSelect={selectSprite}
              projectPath={projectPath}
              selectedIds={selectedSpriteIds}
              spriteIds={orderedSpriteIds}
            />
            <AnimationSettingsSection
              animation={selectedAnimation}
              character={selectedCharacter}
              contentById={contentById}
              onSettingChange={updateSetting}
              onFrameSizesLoad={initializeCharacterSize}
              projectPath={projectPath}
              selectedSpriteIds={selectedSpriteIds}
            />
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{cancelLabel}</Button>
        <Button
          disabled={isLoading || isSaving || !window.manticore?.saveSpritesheets}
          loading={isSaving}
          onClick={saveSpritesheets}
          variant="contained"
        >
          {saveLabel}
        </Button>
      </DialogActions>
    </>
  );
};

const LocalizedConfigureSpritesheetsDialogContent = withLocalizedProps(CONFIGURE_SPRITESHEETS_CONTENT_LOCALE_KEYS)(ConfigureSpritesheetsDialogContent);

export default LocalizedConfigureSpritesheetsDialogContent;

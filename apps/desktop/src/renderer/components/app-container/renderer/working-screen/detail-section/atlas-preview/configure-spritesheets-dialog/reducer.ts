import { ProjectItemId } from '../../../../../constants';

import { createCharacter, DEFAULT_ANIMATION, DEFAULT_SKIN, getInitialSpriteCategories, getNextId } from './helpers';
import type { AnimationData, ConfigureSpritesheetsDialogAction, ConfigureSpritesheetsDialogState } from './types';

export const createInitialState = (isLoading: boolean): ConfigureSpritesheetsDialogState => ({
  characters: {},
  checkedIds: [],
  draggedSpriteIds: [],
  editingSpriteCategory: null,
  isLoading,
  isSaving: false,
  search: '',
  selectedSpriteAnchor: null,
  selectedSpriteIds: new Set(),
  spriteCategories: { animation: null, character: null, skin: null },
  spriteCategoryInputs: { animation: '', character: '', skin: '' }
});

const getSelectedAnimation = (state: ConfigureSpritesheetsDialogState) => {
  const { animation, character, skin } = state.spriteCategories;
  return character && skin && animation ? state.characters[character]?.skins[skin]?.animations[animation] : undefined;
};

const updateSelectedAnimation = (
  state: ConfigureSpritesheetsDialogState,
  update: (animation: AnimationData) => AnimationData
): ConfigureSpritesheetsDialogState => {
  const { animation: animationName, character: characterName, skin: skinName } = state.spriteCategories;
  const character = characterName ? state.characters[characterName] : undefined;
  const skin = character && skinName ? character.skins[skinName] : undefined;
  const animation = skin && animationName ? skin.animations[animationName] : undefined;
  if (!character || !skin || !animation || !characterName || !skinName || !animationName) return state;
  return {
    ...state,
    characters: {
      ...state.characters,
      [characterName]: {
        ...character,
        skins: { ...character.skins, [skinName]: { ...skin, animations: { ...skin.animations, [animationName]: update(animation) } } }
      }
    }
  };
};

export const configureSpritesheetsDialogReducer = (
  state: ConfigureSpritesheetsDialogState,
  action: ConfigureSpritesheetsDialogAction
): ConfigureSpritesheetsDialogState => {
  switch (action.type) {
    case 'animation-fps-changed':
      return updateSelectedAnimation(state, (animation) => ({
        ...animation,
        fps: Math.max(1, Math.min(256, action.payload.value))
      }));
    case 'animation-offset-changed':
      return updateSelectedAnimation(state, (animation) => ({
        ...animation,
        [action.payload.axis]: Math.max(-32768, Math.min(32767, action.payload.value))
      }));
    case 'setting-updated': {
      const { frameId, id, value } = action.payload;
      if (id === 'width' || id === 'height') {
        return configureSpritesheetsDialogReducer(state, {
          payload: { dimension: id, value },
          type: 'character-dimension-changed'
        });
      }
      if (frameId !== ProjectItemId.Empty && (id === 'frameOffsetX' || id === 'frameOffsetY')) {
        return configureSpritesheetsDialogReducer(state, {
          payload: { axis: id === 'frameOffsetX' ? 'offsetX' : 'offsetY', frameId, value },
          type: 'frame-offset-changed'
        });
      }
      if (id === 'fps') return configureSpritesheetsDialogReducer(state, { payload: { value }, type: 'animation-fps-changed' });
      if (id === 'animationOffsetX' || id === 'animationOffsetY') {
        return configureSpritesheetsDialogReducer(state, {
          payload: { axis: id === 'animationOffsetX' ? 'offsetX' : 'offsetY', value },
          type: 'animation-offset-changed'
        });
      }
      return state;
    }
    case 'character-category-selected': {
      const character = state.characters[action.payload.name] ?? createCharacter(getNextId(state.characters));
      const skin = Object.keys(character.skins)[0] ?? DEFAULT_SKIN;
      const animation = Object.keys(character.skins[skin]?.animations ?? {})[0] ?? DEFAULT_ANIMATION;
      const spriteCategories = { animation, character: action.payload.name, skin };
      return {
        ...state,
        characters: state.characters[action.payload.name] ? state.characters : { ...state.characters, [action.payload.name]: character },
        editingSpriteCategory: null,
        selectedSpriteAnchor: null,
        selectedSpriteIds: new Set(),
        spriteCategories,
        spriteCategoryInputs: spriteCategories
      };
    }
    case 'character-dimension-changed': {
      const characterName = state.spriteCategories.character;
      const character = characterName ? state.characters[characterName] : undefined;
      if (!character) return state;
      return {
        ...state,
        characters: {
          ...state.characters,
          [characterName!]: {
            ...character,
            [action.payload.dimension]: Math.max(1, Math.min(65535, action.payload.value))
          }
        }
      };
    }
    case 'character-size-initialized': {
      const characterName = state.spriteCategories.character;
      const character = characterName ? state.characters[characterName] : undefined;
      if (!character) return state;
      return {
        ...state,
        characters: {
          ...state.characters,
          [characterName!]: {
            ...character,
            height: character.height || Math.min(65535, action.payload.height),
            width: character.width || Math.min(65535, action.payload.width)
          }
        }
      };
    }
    case 'animation-category-selected': {
      const character = state.characters[action.payload.characterName];
      if (!character) return state;
      const alreadyExists = Object.values(character.skins).some((skin) => skin.animations[action.payload.animationName]);
      let id = getNextId(state.characters);
      const skins = Object.fromEntries(
        Object.entries(character.skins).map(([skinName, skin]) => [
          skinName,
          alreadyExists
            ? skin
            : {
                ...skin,
                animations: {
                  ...skin.animations,
                  [action.payload.animationName]: { fps: 30, frames: [], id: id++, offsetX: 0, offsetY: 0 }
                }
              }
        ])
      );
      return {
        ...state,
        characters: alreadyExists ? state.characters : { ...state.characters, [action.payload.characterName]: { ...character, skins } },
        editingSpriteCategory: null,
        selectedSpriteAnchor: null,
        selectedSpriteIds: new Set(),
        spriteCategories: { ...state.spriteCategories, animation: action.payload.animationName },
        spriteCategoryInputs: { ...state.spriteCategoryInputs, animation: action.payload.animationName }
      };
    }
    case 'category-edit-cancelled':
      return {
        ...state,
        editingSpriteCategory: null,
        spriteCategoryInputs: { ...state.spriteCategoryInputs, [action.payload.category]: state.spriteCategories[action.payload.category] ?? '' }
      };
    case 'category-edit-started':
      return {
        ...state,
        editingSpriteCategory: action.payload.category,
        spriteCategoryInputs: { ...state.spriteCategoryInputs, [action.payload.category]: state.spriteCategories[action.payload.category] ?? '' }
      };
    case 'category-input-updated':
      return {
        ...state,
        spriteCategoryInputs: { ...state.spriteCategoryInputs, [action.payload.category]: action.payload.value }
      };
    case 'category-renamed': {
      const { category, currentName, nextName } = action.payload;
      if (category === 'character') {
        if (state.characters[nextName] || !state.characters[currentName]) return state;
        const { [currentName]: character, ...characters } = state.characters;
        return {
          ...state,
          characters: { ...characters, [nextName]: character },
          editingSpriteCategory: null,
          spriteCategories: { ...state.spriteCategories, character: nextName },
          spriteCategoryInputs: { ...state.spriteCategoryInputs, character: nextName }
        };
      }
      const characterName = state.spriteCategories.character;
      const character = characterName ? state.characters[characterName] : undefined;
      if (!character) return state;
      if (category === 'skin') {
        if (character.skins[nextName] || !character.skins[currentName]) return state;
        const { [currentName]: skin, ...skins } = character.skins;
        return {
          ...state,
          characters: { ...state.characters, [characterName!]: { ...character, skins: { ...skins, [nextName]: skin } } },
          editingSpriteCategory: null,
          spriteCategories: { ...state.spriteCategories, skin: nextName },
          spriteCategoryInputs: { ...state.spriteCategoryInputs, skin: nextName }
        };
      }
      if (Object.values(character.skins).some((skin) => skin.animations[nextName])) return state;
      const skins = Object.fromEntries(
        Object.entries(character.skins).map(([skinName, skin]) => {
          const { [currentName]: animation, ...animations } = skin.animations;
          return [skinName, animation ? { ...skin, animations: { ...animations, [nextName]: animation } } : skin];
        })
      );
      return {
        ...state,
        characters: { ...state.characters, [characterName!]: { ...character, skins } },
        editingSpriteCategory: null,
        spriteCategories: { ...state.spriteCategories, animation: nextName },
        spriteCategoryInputs: { ...state.spriteCategoryInputs, animation: nextName }
      };
    }
    case 'skin-category-selected': {
      const character = state.characters[action.payload.characterName];
      if (!character) return state;
      const id = getNextId(state.characters);
      const animations = character.skins[action.payload.skinName]
        ? character.skins[action.payload.skinName]!.animations
        : Object.fromEntries(
          Object.keys(Object.values(character.skins)[0]?.animations ?? { [DEFAULT_ANIMATION]: undefined })
            .map((name, index) => [name, { fps: 30, frames: [], id: id + index + 1, offsetX: 0, offsetY: 0 }])
        );
      const animation = state.spriteCategories.animation && state.spriteCategories.skin &&
        character.skins[state.spriteCategories.skin]?.animations[state.spriteCategories.animation]
        ? state.spriteCategories.animation
        : DEFAULT_ANIMATION;
      const spriteCategories = { animation, character: action.payload.characterName, skin: action.payload.skinName };
      return {
        ...state,
        characters: character.skins[action.payload.skinName]
          ? state.characters
          : { ...state.characters, [action.payload.characterName]: { ...character, skins: { ...character.skins, [action.payload.skinName]: { animations, id } } } },
        editingSpriteCategory: null,
        selectedSpriteAnchor: null,
        selectedSpriteIds: new Set(),
        spriteCategories,
        spriteCategoryInputs: spriteCategories
      };
    }
    case 'image-check-toggled':
      return {
        ...state,
        checkedIds: action.payload.checked
          ? state.checkedIds.concat(action.payload.id)
          : state.checkedIds.filter((id) => id !== action.payload.id)
      };
    case 'checked-sprites-added': {
      const animation = getSelectedAnimation(state);
      if (!animation) return { ...state, checkedIds: [] };
      let frameId = getNextId(state.characters);
      const existing = new Set(animation.frames.map((frame) => frame.spriteId));
      const frames = state.checkedIds
        .filter((id) => !existing.has(id))
        .map((spriteId) => ({ id: frameId++, offsetX: 0, offsetY: 0, spriteId }));
      return { ...updateSelectedAnimation(state, (selected) => ({ ...selected, frames: selected.frames.concat(frames) })), checkedIds: [] };
    }
    case 'frame-offset-changed':
      return updateSelectedAnimation(state, (animation) => ({
        ...animation,
        frames: animation.frames.map((frame) =>
          frame.id === action.payload.frameId
            ? { ...frame, [action.payload.axis]: Math.max(-32768, Math.min(32767, action.payload.value)) }
            : frame
        )
      }));
    case 'loading-changed':
      return { ...state, isLoading: action.payload };
    case 'saving-changed':
      return { ...state, isSaving: action.payload };
    case 'search-changed':
      return { ...state, search: action.payload };
    case 'selected-sprites-moved':
      return updateSelectedAnimation(state, (animation) => {
        const frames = [...animation.frames];
        if (action.payload.direction < 0) {
          for (let index = 1; index < frames.length; index++) {
            if (state.selectedSpriteIds.has(frames[index]!.spriteId) && !state.selectedSpriteIds.has(frames[index - 1]!.spriteId))
              [frames[index], frames[index - 1]] = [frames[index - 1]!, frames[index]!];
          }
        } else {
          for (let index = frames.length - 2; index >= 0; index--) {
            if (state.selectedSpriteIds.has(frames[index]!.spriteId) && !state.selectedSpriteIds.has(frames[index + 1]!.spriteId))
              [frames[index], frames[index + 1]] = [frames[index + 1]!, frames[index]!];
          }
        }
        return { ...animation, frames };
      });
    case 'sprite-selected': {
      const { animation, character, skin } = state.spriteCategories;
      const frames = character && skin && animation ? state.characters[character]?.skins[skin]?.animations[animation]?.frames : undefined;
      const orderedSpriteIds = frames?.map((frame) => frame.spriteId) ?? [];
      const currentIndex = orderedSpriteIds.indexOf(action.payload.id);
      if (currentIndex < 0) return state;

      if (action.payload.selectRange && state.selectedSpriteAnchor != null) {
        const anchorIndex = orderedSpriteIds.indexOf(state.selectedSpriteAnchor);
        if (anchorIndex >= 0) {
          const range = orderedSpriteIds.slice(Math.min(anchorIndex, currentIndex), Math.max(anchorIndex, currentIndex) + 1);
          return {
            ...state,
            selectedSpriteIds: action.payload.addToSelection
              ? new Set([...state.selectedSpriteIds, ...range])
              : new Set(range)
          };
        }
      }

      if (!action.payload.addToSelection) {
        return { ...state, selectedSpriteAnchor: action.payload.id, selectedSpriteIds: new Set([action.payload.id]) };
      }
      const selectedSpriteIds = new Set(state.selectedSpriteIds);
      if (selectedSpriteIds.has(action.payload.id)) selectedSpriteIds.delete(action.payload.id);
      else selectedSpriteIds.add(action.payload.id);
      return { ...state, selectedSpriteAnchor: action.payload.id, selectedSpriteIds };
    }
    case 'sprite-category-selected': {
      const value = action.payload.value?.trim() || null;
      if (!value) {
        return {
          ...state,
          editingSpriteCategory: null,
          spriteCategories: { ...state.spriteCategories, [action.payload.category]: null },
          spriteCategoryInputs: { ...state.spriteCategoryInputs, [action.payload.category]: '' }
        };
      }
      if (action.payload.category === 'character') {
        return configureSpritesheetsDialogReducer(state, { payload: { name: value }, type: 'character-category-selected' });
      }
      const characterName = state.spriteCategories.character;
      if (!characterName) return state;
      return action.payload.category === 'skin'
        ? configureSpritesheetsDialogReducer(state, { payload: { characterName, skinName: value }, type: 'skin-category-selected' })
        : configureSpritesheetsDialogReducer(state, { payload: { animationName: value, characterName }, type: 'animation-category-selected' });
    }
    case 'sprite-dropped': {
      const draggedSpriteIds = new Set(state.draggedSpriteIds);
      if (draggedSpriteIds.has(action.payload.targetId)) return state;
      const nextState = updateSelectedAnimation(state, (animation) => {
        const dragged = animation.frames.filter((frame) => draggedSpriteIds.has(frame.spriteId));
        const remaining = animation.frames.filter((frame) => !draggedSpriteIds.has(frame.spriteId));
        const targetIndex = remaining.findIndex((frame) => frame.spriteId === action.payload.targetId);
        return targetIndex < 0
          ? animation
          : { ...animation, frames: [...remaining.slice(0, targetIndex), ...dragged, ...remaining.slice(targetIndex)] };
      });
      return { ...nextState, draggedSpriteIds: [] };
    }
    case 'sprite-drag-started': {
      const draggedSpriteIds = state.selectedSpriteIds.has(action.payload.id) ? [...state.selectedSpriteIds] : [action.payload.id];
      return state.selectedSpriteIds.has(action.payload.id)
        ? { ...state, draggedSpriteIds }
        : {
            ...state,
            draggedSpriteIds,
            selectedSpriteAnchor: action.payload.id,
            selectedSpriteIds: new Set(draggedSpriteIds)
          };
    }
    case 'sprite-removed':
      return {
        ...updateSelectedAnimation(state, (animation) => ({
          ...animation,
          frames: animation.frames.filter((frame) => frame.spriteId !== action.payload.id)
        })),
        selectedSpriteAnchor: state.selectedSpriteAnchor === action.payload.id ? null : state.selectedSpriteAnchor,
        selectedSpriteIds: new Set([...state.selectedSpriteIds].filter((id) => id !== action.payload.id))
      };
    case 'spritesheets-loaded': {
      const spriteCategories = getInitialSpriteCategories(action.payload.characters);
      return {
        ...state,
        characters: action.payload.characters,
        spriteCategories,
        spriteCategoryInputs: {
          animation: spriteCategories.animation ?? '',
          character: spriteCategories.character ?? '',
          skin: spriteCategories.skin ?? ''
        }
      };
    }
  }
};

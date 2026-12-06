import type { ConfigureSpritesheetsDialogAction, ConfigureSpritesheetsDialogState } from './types';
import { createCharacter, DEFAULT_ANIMATION, DEFAULT_SKIN, getNextId } from './helpers';

export const createInitialState = (isLoading: boolean): ConfigureSpritesheetsDialogState => ({
  characters: {},
  checkedIds: [],
  editingSpriteCategory: null,
  isLoading,
  isSaving: false,
  search: '',
  selectedSpriteIds: new Set(),
  spriteCategories: { animation: null, character: null, skin: null },
  spriteCategoryInputs: { animation: '', character: '', skin: '' }
});

export const configureSpritesheetsDialogReducer = (
  state: ConfigureSpritesheetsDialogState,
  action: ConfigureSpritesheetsDialogAction
): ConfigureSpritesheetsDialogState => {
  switch (action.type) {
  case 'character-category-selected': {
    const character = state.characters[action.payload.name] ?? createCharacter(getNextId(state.characters));
    const skin = Object.keys(character.skins)[0] ?? DEFAULT_SKIN;
    const animation = Object.keys(character.skins[skin]?.animations ?? {})[0] ?? DEFAULT_ANIMATION;
    const spriteCategories = { animation, character: action.payload.name, skin };
    return {
      ...state,
      characters: state.characters[action.payload.name] ? state.characters : { ...state.characters, [action.payload.name]: character },
      selectedSpriteIds: new Set(),
      spriteCategories,
      spriteCategoryInputs: spriteCategories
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
      selectedSpriteIds: new Set(),
      spriteCategories,
      spriteCategoryInputs: spriteCategories
    };
  }
  case 'characters-updated':
    return { ...state, characters: typeof action.payload === 'function' ? action.payload(state.characters) : action.payload };
  case 'checked-ids-updated':
    return { ...state, checkedIds: typeof action.payload === 'function' ? action.payload(state.checkedIds) : action.payload };
  case 'editing-category-changed':
    return { ...state, editingSpriteCategory: action.payload };
  case 'loading-changed':
    return { ...state, isLoading: action.payload };
  case 'saving-changed':
    return { ...state, isSaving: action.payload };
  case 'search-changed':
    return { ...state, search: action.payload };
  case 'selected-sprite-ids-updated':
    return { ...state, selectedSpriteIds: typeof action.payload === 'function' ? action.payload(state.selectedSpriteIds) : action.payload };
  case 'sprite-categories-updated':
    return { ...state, spriteCategories: typeof action.payload === 'function' ? action.payload(state.spriteCategories) : action.payload };
  case 'sprite-category-inputs-updated':
    return { ...state, spriteCategoryInputs: typeof action.payload === 'function' ? action.payload(state.spriteCategoryInputs) : action.payload };
  }
};

export type SpriteCategory = 'animation' | 'character' | 'skin';

type U16 = number;
type I16 = number;

export type FrameData = { id: U16; offsetX: I16; offsetY: I16; spriteId: U16 };
export type AnimationData = { fps: U16; frames: FrameData[]; id: U16; offsetX: I16; offsetY: I16 };
export type SkinData = { animations: Record<string, AnimationData>; id: U16 };
export type CharacterData = { height: U16; id: U16; skins: Record<string, SkinData>; width: U16 };
export type Characters = Record<string, CharacterData>;

export type ConfigureSpritesheetsDialogState = {
  characters: Characters;
  checkedIds: readonly number[];
  editingSpriteCategory: SpriteCategory | null;
  isLoading: boolean;
  isSaving: boolean;
  search: string;
  selectedSpriteIds: ReadonlySet<number>;
  spriteCategories: Record<SpriteCategory, string | null>;
  spriteCategoryInputs: Record<SpriteCategory, string>;
};

export type StateUpdate<T> = T | ((value: T) => T);

export type ConfigureSpritesheetsDialogAction =
  | { type: 'character-category-selected'; payload: { name: string } }
  | { type: 'skin-category-selected'; payload: { characterName: string; skinName: string } }
  | { type: 'characters-updated'; payload: StateUpdate<Characters> }
  | { type: 'checked-ids-updated'; payload: StateUpdate<readonly number[]> }
  | { type: 'editing-category-changed'; payload: SpriteCategory | null }
  | { type: 'loading-changed'; payload: boolean }
  | { type: 'saving-changed'; payload: boolean }
  | { type: 'search-changed'; payload: string }
  | { type: 'selected-sprite-ids-updated'; payload: StateUpdate<ReadonlySet<number>> }
  | { type: 'sprite-categories-updated'; payload: StateUpdate<Record<SpriteCategory, string | null>> }
  | { type: 'sprite-category-inputs-updated'; payload: StateUpdate<Record<SpriteCategory, string>> };

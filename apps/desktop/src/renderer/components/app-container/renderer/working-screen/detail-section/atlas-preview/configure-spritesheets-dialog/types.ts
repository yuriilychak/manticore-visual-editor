export type SpriteCategory = 'animation' | 'character' | 'skin';

type U16 = number;
type U32 = number;
type I16 = number;

export type FrameData = { id: U16; offsetX: I16; offsetY: I16; spriteId: U32 };
export type AnimationData = { fps: U16; frames: FrameData[]; id: U16; offsetX: I16; offsetY: I16 };
export type SkinData = { animations: Record<string, AnimationData>; id: U16 };
export type CharacterData = { height: U16; id: U16; skins: Record<string, SkinData>; width: U16 };
export type Characters = Record<string, CharacterData>;

export type ConfigureSpritesheetsDialogState = {
  characters: Characters;
  checkedIds: readonly number[];
  draggedSpriteIds: readonly number[];
  editingSpriteCategory: SpriteCategory | null;
  isLoading: boolean;
  isSaving: boolean;
  search: string;
  selectedSpriteAnchor: number | null;
  selectedSpriteIds: ReadonlySet<number>;
  spriteCategories: Record<SpriteCategory, string | null>;
  spriteCategoryInputs: Record<SpriteCategory, string>;
};

export type ConfigureSpritesheetsDialogAction =
  | { type: 'character-category-selected'; payload: { name: string } }
  | { type: 'character-dimension-changed'; payload: { dimension: 'height' | 'width'; value: number } }
  | { type: 'character-size-initialized'; payload: { height: number; width: number } }
  | { type: 'animation-category-selected'; payload: { animationName: string; characterName: string } }
  | { type: 'animation-fps-changed'; payload: { value: number } }
  | { type: 'animation-offset-changed'; payload: { axis: 'offsetX' | 'offsetY'; value: number } }
  | { type: 'setting-updated'; payload: { frameId: number; id: string; value: number } }
  | { type: 'category-edit-cancelled'; payload: { category: SpriteCategory } }
  | { type: 'category-edit-started'; payload: { category: SpriteCategory } }
  | { type: 'category-input-updated'; payload: { category: SpriteCategory; value: string } }
  | { type: 'category-renamed'; payload: { category: SpriteCategory; currentName: string; nextName: string } }
  | { type: 'skin-category-selected'; payload: { characterName: string; skinName: string } }
  | { type: 'image-check-toggled'; payload: { checked: boolean; id: number } }
  | { type: 'frame-offset-changed'; payload: { axis: 'offsetX' | 'offsetY'; frameId: number; value: number } }
  | { type: 'loading-changed'; payload: boolean }
  | { type: 'saving-changed'; payload: boolean }
  | { type: 'search-changed'; payload: string }
  | { type: 'selected-sprites-moved'; payload: { direction: -1 | 1 } }
  | { type: 'checked-sprites-added' }
  | { type: 'sprite-dropped'; payload: { targetId: number } }
  | { type: 'sprite-drag-started'; payload: { id: number } }
  | { type: 'sprite-removed'; payload: { id: number } }
  | { type: 'sprite-selected'; payload: { addToSelection: boolean; id: number; selectRange: boolean } }
  | { type: 'sprite-category-selected'; payload: { category: SpriteCategory; value: string | null } }
  | { type: 'spritesheets-loaded'; payload: { characters: Characters } }

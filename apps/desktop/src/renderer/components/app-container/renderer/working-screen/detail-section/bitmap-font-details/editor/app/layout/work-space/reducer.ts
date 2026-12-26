import { zoomAtPoint } from '../../hooks/zoom-at-point';

const INITIAL_TRANSFORM = { scale: 1, offsetX: 0, offsetY: 0 };

export const INITIAL_WORKSPACE = {
  atlas: INITIAL_TRANSFORM,
  preview: INITIAL_TRANSFORM,
  selectedAtlas: 'Latin',
  isDarkBg: false,
  showBaselines: true,
  selectLetter: '',
  selectNextLetter: ''
};

type Canvas = 'atlas' | 'preview';
export type WorkspaceAction =
  | { type: 'pan'; canvas: Canvas; offsetX: number; offsetY: number }
  | { type: 'zoom'; canvas: Canvas; factor: number; x: number; y: number }
  | { type: 'scale'; canvas: Canvas; scale: number }
  | { type: 'select-atlas'; name: string }
  | { type: 'select-letter'; letter: string; next: string }
  | { type: 'toggle-background' }
  | { type: 'toggle-baselines' };

export function workspaceReducer(state: typeof INITIAL_WORKSPACE, action: WorkspaceAction) {
  switch (action.type) {
    case 'select-atlas':
      return { ...state, selectedAtlas: action.name };
    case 'select-letter':
      return { ...state, selectLetter: action.letter, selectNextLetter: action.next };
    case 'toggle-background':
      return { ...state, isDarkBg: !state.isDarkBg };
    case 'toggle-baselines':
      return { ...state, showBaselines: !state.showBaselines };
    case 'scale':
      return {
        ...state,
        [action.canvas]: { ...state[action.canvas], scale: Math.min(100, Math.max(0.01, action.scale)) }
      };
  }

  const { scale, offsetX, offsetY } = state[action.canvas];
  const next =
    action.type === 'zoom'
      ? zoomAtPoint(scale, offsetX, offsetY, action.factor, action.x, action.y)
      : { scale, offsetX: offsetX + action.offsetX / scale, offsetY: offsetY + action.offsetY / scale };
  if (action.canvas === 'atlas') {
    next.offsetX = Math.max(-256, Math.min(256, next.offsetX));
    next.offsetY = Math.max(-256, Math.min(256, next.offsetY));
  }
  return { ...state, [action.canvas]: next };
}

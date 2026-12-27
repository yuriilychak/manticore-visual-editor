import type { EditorPhase, FontDraft, FontFieldChange } from './types';

type State = {
  error: string | null;
  phase: EditorPhase;
  fontDraft: FontDraft | null;
  focusGroup: string | null;
};

type Action =
  | { type: 'loaded'; fontDraft: FontDraft }
  | { type: 'changeFont'; change: FontFieldChange }
  | { type: 'applyFont' }
  | { type: 'focusGroup'; name: string }
  | { type: 'ready' }
  | { type: 'save' }
  | { type: 'error'; message: string };

export const INITIAL_STATE: State = { phase: 'loading', error: null, fontDraft: null, focusGroup: null };

function updateFont(draft: FontDraft, [value, id]: FontFieldChange): FontDraft {
  const next = { ...draft, dirty: true };
  switch (id) {
    case 'fontSize':
      return { ...next, size: value, sizeRange: [value, value] };
    case 'minSize':
      return { ...next, sizeRange: [value, draft.sizeRange[1]] };
    case 'maxSize':
      return { ...next, sizeRange: [draft.sizeRange[0], value] };
    case 'lineHeight':
      return { ...next, lineHeight: value };
    case 'variationSettings':
      return { ...next, variationSettings: value };
    case 'composit':
      return { ...next, composit: value };
  }
}

export function editReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loaded':
      return { ...state, phase: 'ready', fontDraft: action.fontDraft };
    case 'changeFont':
      return state.fontDraft ? { ...state, fontDraft: updateFont(state.fontDraft, action.change) } : state;
    case 'applyFont':
      return state.fontDraft ? { ...state, fontDraft: { ...state.fontDraft, dirty: false } } : state;
    case 'focusGroup':
      return { ...state, focusGroup: action.name };
    case 'ready':
      return { ...state, phase: 'ready' };
    case 'save':
      return { ...state, phase: 'saving', error: null };
    case 'error':
      return { ...state, error: action.message, phase: state.phase === 'loading' ? 'failed' : 'ready' };
  }
}

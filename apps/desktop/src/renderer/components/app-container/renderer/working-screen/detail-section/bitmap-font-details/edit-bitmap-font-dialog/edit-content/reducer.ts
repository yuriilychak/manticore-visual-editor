import type { EditorPhase } from '../editor/app/layout/types';

type State = {
  error: string | null;
  phase: EditorPhase | 'failed';
};

type Action = { type: 'ready' } | { type: 'save' } | { type: 'error'; message: string };

export const INITIAL_STATE: State = { phase: 'loading', error: null };

export function editReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'ready':
      return { ...state, phase: 'ready' };
    case 'save':
      return { ...state, phase: 'saving', error: null };
    case 'error':
      return { ...state, error: action.message, phase: state.phase === 'loading' ? 'failed' : 'ready' };
  }
}

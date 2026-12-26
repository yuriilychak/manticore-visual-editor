import type { EmbeddedBitmapFontProject } from '../editor/app/app';
import type { ProjectAction } from '../use-bitmap-font-project';

type State = {
  project: EmbeddedBitmapFontProject | null;
  error: string | null;
  phase: 'loading' | 'ready' | 'saving';
};

type Action = ProjectAction | { type: 'ready' } | { type: 'save' };

export const INITIAL_STATE: State = { project: null, phase: 'loading', error: null };

export function editReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loading':
      return { ...state, project: null, phase: 'loading', error: null };
    case 'loaded':
      return { ...state, project: action.project };
    case 'ready':
      return { ...state, phase: 'ready' };
    case 'save':
      return { ...state, phase: 'saving', error: null };
    case 'error':
      return { ...state, error: action.message, phase: state.phase === 'saving' ? 'ready' : state.phase };
  }
}

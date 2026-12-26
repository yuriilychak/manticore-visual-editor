type State = {
  error: string | null;
  isComplete: boolean;
  startedAt: number;
  seconds: number;
  stage: string;
  progress: number;
};

type Action =
  | { type: 'error'; message: string }
  | { type: 'tick'; now: number }
  | { type: 'progress'; stage: string; progress?: number }
  | { type: 'generated' };

export function createGenerationState(startedAt: number): State {
  return {
    error: null,
    isComplete: false,
    startedAt,
    seconds: 0,
    stage: 'Loading saved bitmap font',
    progress: 0
  };
}

export function generationReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'error':
      return { ...state, error: action.message };
    case 'tick':
      return { ...state, seconds: Math.floor((action.now - state.startedAt) / 1000) };
    case 'progress':
      return { ...state, stage: action.stage, progress: action.progress ?? state.progress };
    case 'generated':
      return {
        ...state,
        isComplete: true,
        stage: 'Generation complete',
        progress: 100
      };
  }
}

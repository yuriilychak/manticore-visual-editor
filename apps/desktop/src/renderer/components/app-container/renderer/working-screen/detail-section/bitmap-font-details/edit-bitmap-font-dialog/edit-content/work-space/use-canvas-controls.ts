import { type Dispatch, type RefObject } from 'react';

import useDrag from '../hooks/use-drag';
import useWheel from '../hooks/use-wheel';

import type { WorkspaceAction } from './reducer';

export function useCanvasControls(
  canvas: 'atlas' | 'preview',
  ref: RefObject<HTMLElement | null>,
  dispatch: Dispatch<WorkspaceAction>
) {
  useWheel(ref, (zoom) => dispatch({ type: 'zoom', canvas, ...zoom }));
  return useDrag((offset) => dispatch({ type: 'pan', canvas, ...offset }));
}

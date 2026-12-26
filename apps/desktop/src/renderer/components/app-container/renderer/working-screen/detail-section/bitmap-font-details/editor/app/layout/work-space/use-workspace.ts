import { createContext, type Dispatch, type RefObject, useContext } from 'react';

import useDrag from '../../hooks/use-drag';
import useWheel from '../../hooks/use-wheel';

import type { INITIAL_WORKSPACE, WorkspaceAction } from './reducer';

export const WorkspaceContext = createContext<[typeof INITIAL_WORKSPACE, Dispatch<WorkspaceAction>] | null>(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('Missing bitmap font workspace');
  return value;
}

export function useCanvasControls(canvas: 'atlas' | 'preview', ref: RefObject<HTMLDivElement | null>) {
  const [, dispatch] = useWorkspace();
  useWheel(ref, (zoom) => dispatch({ type: 'zoom', canvas, ...zoom }));
  return useDrag((offset) => dispatch({ type: 'pan', canvas, ...offset }));
}

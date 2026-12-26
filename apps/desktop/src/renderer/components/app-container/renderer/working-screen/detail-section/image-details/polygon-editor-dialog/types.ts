import type { Point } from './polygon-editor-builder';

export type PolygonActionId = 'previous' | 'next' | 'delete';

export type PointerState = {
  dragged: number;
  pendingInsertion: Point | null;
};

import type { Point } from './PolygonEditorBuilder';

export type PolygonActionId = 'previous' | 'next' | 'delete';

export type PointerState = {
  dragged: number;
  pendingInsertion: Point | null;
};

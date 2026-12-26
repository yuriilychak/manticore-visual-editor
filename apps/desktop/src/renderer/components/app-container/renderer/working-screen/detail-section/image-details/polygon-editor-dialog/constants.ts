import type { PointerState, PolygonActionId } from './types';

export const CHECKER_SIZE = 16;
export const DEFAULT_POINTER_STATE: PointerState = { dragged: -1, pendingInsertion: null };
export const EDITABLE_POLYGON_COLOR = '#0288d1';
export const POINT_SIZE = 8;
export const POLYGON_EDITOR_CANVAS_HEIGHT = 480;
export const POLYGON_EDITOR_CANVAS_WIDTH = 720;
export const POLYGON_EDITOR_ZOOM_DEFAULT = 1;
export const POLYGON_EDITOR_ZOOM_MAX = 4;
export const POLYGON_EDITOR_ZOOM_MIN = 0.25;
export const POLYGON_EDITOR_ZOOM_STEP = 0.25;
export const POLYGON_ACTION_ORDER: readonly PolygonActionId[] = ['previous', 'next', 'delete'];
export const REFERENCE_POLYGON_COLOR = '#90a4ae';

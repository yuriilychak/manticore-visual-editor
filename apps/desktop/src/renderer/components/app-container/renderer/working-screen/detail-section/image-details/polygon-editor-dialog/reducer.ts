import { POLYGON_EDITOR_ZOOM_DEFAULT } from './constants';
import { insertPointAtNearestEdge } from './helpers';
import type { Point } from './polygon-editor-builder';

type PolygonEditorState = {
  bitmap: ImageBitmap | null;
  history: Point[][];
  points: Point[];
  saving: boolean;
  selectedPolygonIndex: number;
  zoom: number;
};

type PolygonEditorAction =
  | { type: 'bitmap-loaded'; payload: { bitmap: ImageBitmap } }
  | { type: 'history-pushed' }
  | { type: 'point-inserted'; payload: { point: Point } }
  | { type: 'point-moved'; payload: { index: number; point: Point } }
  | { type: 'point-removed'; payload: { index: number } }
  | { type: 'polygon-selected'; payload: { index: number; points: Int16Array } }
  | { type: 'saving-changed'; payload: { saving: boolean } }
  | { type: 'undo' }
  | { type: 'zoom-changed'; payload: { zoom: number } };

const createPoints = (points: Int16Array) => Array.from({ length: points.length / 2 }, (_, index) => ({ x: points[index * 2], y: points[index * 2 + 1] }));

export const createInitialPolygonEditorState = (initialPoints: Int16Array): PolygonEditorState => ({
  bitmap: null,
  history: [],
  points: createPoints(initialPoints),
  saving: false,
  selectedPolygonIndex: 0,
  zoom: POLYGON_EDITOR_ZOOM_DEFAULT
});

const withHistory = (state: PolygonEditorState, points: Point[]): PolygonEditorState => ({ ...state, history: [...state.history, state.points], points });

export const polygonEditorReducer = (state: PolygonEditorState, action: PolygonEditorAction): PolygonEditorState => {
  switch (action.type) {
    case 'bitmap-loaded':
      return { ...state, bitmap: action.payload.bitmap };
    case 'history-pushed':
      return { ...state, history: [...state.history, state.points] };
    case 'point-inserted':
      return withHistory(state, insertPointAtNearestEdge(state.points, action.payload.point));
    case 'point-moved':
      return { ...state, points: state.points.map((point, index) => index === action.payload.index ? action.payload.point : point) };
    case 'point-removed':
      return withHistory(state, state.points.filter((_, index) => index !== action.payload.index));
    case 'polygon-selected':
      return { ...state, history: [], points: createPoints(action.payload.points), selectedPolygonIndex: action.payload.index };
    case 'saving-changed':
      return { ...state, saving: action.payload.saving };
    case 'undo': {
      const points = state.history.at(-1);
      return points ? { ...state, history: state.history.slice(0, -1), points } : state;
    }
    case 'zoom-changed':
      return { ...state, zoom: action.payload.zoom };
  }
};

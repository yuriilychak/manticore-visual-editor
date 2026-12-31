import { DelaunayTriangulation } from 'delaunay-triangulation';
import { RayCasting } from 'ray-casting';
import { type MouseEvent, type PointerEvent, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { type DialogProps, useTheme } from '@mui/material';

import { DEFAULT_POINTER_STATE, POLYGON_EDITOR_ZOOM_DEFAULT } from '../polygon-editor-dialog/constants';
import { createBitmap, getPointIndexAt, insertPointAtNearestEdge, serializePoints, toPoint } from '../polygon-editor-dialog/helpers';
import type { Point } from '../polygon-editor-dialog/polygon-editor-builder';
import type { PointerState } from '../polygon-editor-dialog/types';

import MeshEditorBuilder from './mesh-editor-builder';

type Mesh = { meshPoints: Int16Array; meshTriangles: Uint8Array; points: Int16Array; triangles: Uint8Array };
type Snapshot = { boundary: Point[]; innerPoints: Point[] };
type State = { bitmap: ImageBitmap | null; boundary: Point[]; history: Snapshot[]; innerPoints: Point[]; saving: boolean; selectedPolygonIndex: number; zoom: number };
type Action =
  | { type: 'bitmap-loaded'; bitmap: ImageBitmap }
  | { type: 'changed'; boundary: Point[]; innerPoints: Point[]; history?: boolean }
  | { type: 'polygon-selected'; index: number; mesh: Mesh }
  | { type: 'saving-changed'; saving: boolean }
  | { type: 'undo' }
  | { type: 'zoom-changed'; zoom: number };

const toPoints = (points: Int16Array) => Array.from({ length: points.length / 2 }, (_, index) => ({ x: points[index * 2], y: points[index * 2 + 1] }));
const snapshot = (state: State): Snapshot => ({ boundary: state.boundary, innerPoints: state.innerPoints });
const initialState = (mesh: Mesh): State => ({ bitmap: null, boundary: toPoints(mesh.points), history: [], innerPoints: toPoints(mesh.meshPoints), saving: false, selectedPolygonIndex: 0, zoom: POLYGON_EDITOR_ZOOM_DEFAULT });
const reducer = (state: State, action: Action): State => {
  switch (action.type) {
    case 'bitmap-loaded': return { ...state, bitmap: action.bitmap };
    case 'changed': return { ...state, boundary: action.boundary, history: action.history === false ? state.history : [...state.history, snapshot(state)], innerPoints: action.innerPoints };
    case 'polygon-selected': return { ...state, boundary: toPoints(action.mesh.points), history: [], innerPoints: toPoints(action.mesh.meshPoints), selectedPolygonIndex: action.index };
    case 'saving-changed': return { ...state, saving: action.saving };
    case 'undo': {
      const previous = state.history.at(-1);
      return previous ? { ...state, ...previous, history: state.history.slice(0, -1) } : state;
    }
    case 'zoom-changed': return { ...state, zoom: action.zoom };
  }
};

export type MeshEditorDialogProps = {
  format: string;
  image: ArrayBuffer;
  maxPointCount: number;
  meshes: readonly Mesh[];
  onClose: () => void;
  onSubmit: (polygonIndex: number, points: Int16Array, meshPoints: Int16Array, triangles: Uint8Array) => Promise<void>;
  open: boolean;
};

export const useMeshEditorDialog = ({ format, image, maxPointCount, meshes, onClose, onSubmit, open }: MeshEditorDialogProps) => {
  const theme = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerStateRef = useRef<PointerState>(DEFAULT_POINTER_STATE);
  const dragHistoryRecordedRef = useRef(false);
  const [state, dispatch] = useReducer(reducer, meshes[0], initialState);
  const [rayCasting, setRayCasting] = useState<RayCasting | null>(null);
  const [triangulation, setTriangulation] = useState<DelaunayTriangulation | null>(null);
  const { bitmap, boundary, history, innerPoints, saving, selectedPolygonIndex, zoom } = state;
  const pointCount = boundary.length + innerPoints.length;
  const canAddPoints = pointCount < 256;
  const canSubmit = boundary.length >= 3 && boundary.length <= maxPointCount && pointCount <= 256;

  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all([RayCasting.create(), DelaunayTriangulation.create()]).then(([ray, delaunay]) => {
      if (active) { setRayCasting(ray); setTriangulation(delaunay); }
    });
    return () => { active = false; setRayCasting(null); setTriangulation(null); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const request = { active: true };
    void createBitmap({ format, image, request }).then((loaded) => { if (loaded) dispatch({ type: 'bitmap-loaded', bitmap: loaded }); });
    return () => { request.active = false; };
  }, [format, image, open]);
  useEffect(() => () => bitmap?.close(), [bitmap]);
  const triangles = useMemo(() => {
    if (!triangulation || boundary.length < 3) return new Uint8Array(0);
    const indices = triangulation.triangulate(boundary, innerPoints);
    return Uint8Array.from(indices);
  }, [boundary, innerPoints, triangulation]);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas && context && bitmap) new MeshEditorBuilder({ bitmap, boundary, canvas, context, innerPoints, meshes, selectedPolygonIndex, theme, triangles, zoom }).draw();
  }, [bitmap, boundary, innerPoints, meshes, selectedPolygonIndex, theme, triangles, zoom]);

  const getPoint = useCallback((event: { clientX: number; clientY: number }) => toPoint(canvasRef.current, bitmap, zoom, event), [bitmap, zoom]);
  const updatePoint = useCallback((index: number, point: Point) => {
    if (index < boundary.length) dispatch({ type: 'changed', boundary: boundary.map((value, current) => current === index ? point : value), history: false, innerPoints });
    else dispatch({ type: 'changed', boundary, history: false, innerPoints: innerPoints.map((value, current) => current === index - boundary.length ? point : value) });
  }, [boundary, innerPoints]);
  const handlePointerDown = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    const result = getPoint(event);
    if (!result) return;
    const index = getPointIndexAt([...boundary, ...innerPoints], result.point, result.scale);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragHistoryRecordedRef.current = false;
    pointerStateRef.current = index >= 0 ? { ...DEFAULT_POINTER_STATE, dragged: index } : { ...DEFAULT_POINTER_STATE, pendingInsertion: result.point };
  }, [boundary, getPoint, innerPoints]);
  const dragFrame = useRef<number | null>(null);
  const pendingDrag = useRef<Point | null>(null);
  const cancelDrag = useCallback(() => {
    if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
    dragFrame.current = null;
    pendingDrag.current = null;
  }, []);
  useEffect(() => cancelDrag, [cancelDrag, open, selectedPolygonIndex]);
  const flushDrag = useCallback(() => {
    const point = pendingDrag.current;
    cancelDrag();
    if (!point || pointerStateRef.current.dragged < 0) return;
    if (!dragHistoryRecordedRef.current) {
      dispatch({ type: 'changed', boundary, innerPoints });
      dragHistoryRecordedRef.current = true;
    }
    updatePoint(pointerStateRef.current.dragged, point);
  }, [boundary, cancelDrag, innerPoints, updatePoint]);
  const handlePointerMove = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (pointerStateRef.current.dragged < 0) return;
    const result = getPoint(event);
    if (!result) return;
    pendingDrag.current = result.point;
    dragFrame.current ??= requestAnimationFrame(flushDrag);
  }, [flushDrag, getPoint]);
  const handlePointerCancel = useCallback(() => {
    cancelDrag();
    pointerStateRef.current = DEFAULT_POINTER_STATE;
    dragHistoryRecordedRef.current = false;
  }, [cancelDrag]);
  const handlePointerUp = useCallback(() => {
    flushDrag();
    const point = pointerStateRef.current.pendingInsertion;
    pointerStateRef.current = DEFAULT_POINTER_STATE;
    dragHistoryRecordedRef.current = false;
    if (!point || !canAddPoints || !rayCasting) return;
    const location = rayCasting.locatePoint(boundary, point);
    if (location !== 'inside' && boundary.length >= maxPointCount) return;
    dispatch(location === 'inside'
      ? { type: 'changed', boundary, innerPoints: [...innerPoints, point] }
      : { type: 'changed', boundary: insertPointAtNearestEdge(boundary, point), innerPoints });
  }, [boundary, canAddPoints, flushDrag, innerPoints, maxPointCount, rayCasting]);
  const handleDoubleClick = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const result = getPoint(event);
    if (!result) return;
    const index = getPointIndexAt([...boundary, ...innerPoints], result.point, result.scale);
    if (index < 0 || (index < boundary.length && boundary.length <= 3)) return;
    dispatch(index < boundary.length
      ? { type: 'changed', boundary: boundary.filter((_, current) => current !== index), innerPoints }
      : { type: 'changed', boundary, innerPoints: innerPoints.filter((_, current) => current !== index - boundary.length) });
  }, [boundary, getPoint, innerPoints]);
  const submit = useCallback(async () => {
    if (!canSubmit) return;
    dispatch({ type: 'saving-changed', saving: true });
    try { await onSubmit(selectedPolygonIndex, serializePoints(boundary), serializePoints(innerPoints), triangles); } finally { dispatch({ type: 'saving-changed', saving: false }); }
  }, [boundary, canSubmit, innerPoints, onSubmit, selectedPolygonIndex, triangles]);
  const selectPolygon = useCallback((index: number) => dispatch({ type: 'polygon-selected', index, mesh: meshes[index] }), [meshes]);
  const undo = useCallback(() => { if (!saving && history.length) dispatch({ type: 'undo' }); }, [history.length, saving]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); }
      if (event.key.toLowerCase() === 's') { event.preventDefault(); void submit(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submit, undo]);
  const handleClose = useCallback<NonNullable<DialogProps['onClose']>>(() => { if (!saving) onClose(); }, [onClose, saving]);

  return { boundary, canNavigatePolygons: meshes.length > 1, canSubmit, canvasRef, handleClose, handleDoubleClick, handlePointerCancel, handlePointerDown, handlePointerMove, handlePointerUp, saving, selectNextPolygon: () => selectPolygon((selectedPolygonIndex + 1) % meshes.length), selectPreviousPolygon: () => selectPolygon((selectedPolygonIndex + meshes.length - 1) % meshes.length), setZoom: (value: number) => dispatch({ type: 'zoom-changed', zoom: value }), submit, triangles, undo, zoom };
};

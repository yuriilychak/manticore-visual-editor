import { type MouseEvent, type PointerEvent, useCallback, useEffect, useReducer, useRef } from 'react';

import { type DialogProps, useTheme } from '@mui/material';

import { DEFAULT_POINTER_STATE } from './constants';
import { createBitmap, getPointIndexAt, serializePoints, toPoint } from './helpers';
import PolygonEditorBuilder from './polygon-editor-builder';
import { createInitialPolygonEditorState, polygonEditorReducer } from './reducer';
import type { PointerState } from './types';

export type PolygonEditorDialogProps = {
  image: ArrayBuffer;
  format: string;
  maxPointCount: number;
  onClose: () => void;
  onDelete: (polygonIndex: number) => Promise<void | false>;
  onSubmit: (polygonIndex: number, points: Int16Array) => Promise<void>;
  open: boolean;
  polygons: readonly Int16Array[];
};

export const usePolygonEditorDialog = ({ format, image, maxPointCount, onClose, onDelete, onSubmit, open, polygons }: PolygonEditorDialogProps) => {
  const theme = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, dispatch] = useReducer(polygonEditorReducer, polygons[0], createInitialPolygonEditorState);
  const { bitmap, history, points, saving, selectedPolygonIndex, zoom } = state;
  const polygonCount = polygons.length;
  const canNavigatePolygons = polygonCount > 1;
  const pointCount = points.length;
  const canAddPoints = pointCount < maxPointCount;
  const canRemovePoints = pointCount > 3;
  const canSubmit = pointCount >= 3 && pointCount <= maxPointCount;
  const pointerStateRef = useRef<PointerState>(DEFAULT_POINTER_STATE);
  const dragHistoryRecordedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const request = { active: true };
    void createBitmap({ format, image, request }).then((bitmap) => {
      if (bitmap) dispatch({ type: 'bitmap-loaded', payload: { bitmap } });
    });
    return () => { request.active = false; };
  }, [format, image, open]);

  useEffect(() => () => bitmap?.close(), [bitmap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !bitmap) return;

    const allPoints = polygons.filter((_, index) => index !== selectedPolygonIndex);
    new PolygonEditorBuilder({ allPoints, bitmap, canvas, context, points, theme, zoom }).draw();
  }, [bitmap, points, polygons, selectedPolygonIndex, theme, zoom]);

  const getPoint = useCallback((event: { clientX: number; clientY: number }) => toPoint(canvasRef.current, bitmap, zoom, event), [bitmap, zoom]);
  const handleDoubleClick = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    const result = getPoint(event);
    if (!result) return;
    const { point, scale } = result;
    const index = getPointIndexAt(points, point, scale);
    if (index >= 0 && canRemovePoints) dispatch({ type: 'point-removed', payload: { index } });
    else if (canAddPoints) dispatch({ type: 'point-inserted', payload: { point } });
  }, [canAddPoints, canRemovePoints, getPoint, points]);

  const handlePointerDown = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    const result = getPoint(event);
    if (!result) return;
    const { point, scale } = result;
    const index = getPointIndexAt(points, point, scale);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragHistoryRecordedRef.current = false;
    pointerStateRef.current = index >= 0
      ? { ...DEFAULT_POINTER_STATE, dragged: index }
      : { ...DEFAULT_POINTER_STATE, pendingInsertion: point };
  }, [getPoint, points]);
  
  const handlePointerMove = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    const index = pointerStateRef.current.dragged;
    const result = getPoint(event);
    if (index < 0 || !result) return;
    if (!dragHistoryRecordedRef.current) {
      dispatch({ type: 'history-pushed' });
      dragHistoryRecordedRef.current = true;
    }
    dispatch({ type: 'point-moved', payload: { index, point: result.point } });
  }, [getPoint]);
  
  const handlePointerUp = useCallback(() => {
    const { pendingInsertion } = pointerStateRef.current;
    if (pendingInsertion && canAddPoints) dispatch({ type: 'point-inserted', payload: { point: pendingInsertion } });
    pointerStateRef.current = DEFAULT_POINTER_STATE;
    dragHistoryRecordedRef.current = false;
  }, [canAddPoints]);
  
  const submit = useCallback(async () => {
    if (!canSubmit) return;
    dispatch({ type: 'saving-changed', payload: { saving: true } });
    try { await onSubmit(selectedPolygonIndex, serializePoints(points)); } finally { dispatch({ type: 'saving-changed', payload: { saving: false } }); }
  }, [canSubmit, onSubmit, points, selectedPolygonIndex]);
  const undo = useCallback(() => {
    if (!saving && history.length) dispatch({ type: 'undo' });
  }, [history.length, saving]);
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (canSubmit && !saving) void submit();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canSubmit, open, saving, submit, undo]);
  const selectPolygon = useCallback((index: number) => dispatch({ type: 'polygon-selected', payload: { index, points: polygons[index] } }), [polygons]);
  const selectPreviousPolygon = useCallback(() => {
    if (!canNavigatePolygons) return;
    selectPolygon((selectedPolygonIndex + polygonCount - 1) % polygonCount);
  }, [canNavigatePolygons, polygonCount, selectPolygon, selectedPolygonIndex]);
  const selectNextPolygon = useCallback(() => {
    if (!canNavigatePolygons) return;
    selectPolygon((selectedPolygonIndex + 1) % polygonCount);
  }, [canNavigatePolygons, polygonCount, selectPolygon, selectedPolygonIndex]);
  const deletePolygon = useCallback(async () => {
    if (!canNavigatePolygons) return;
    dispatch({ type: 'saving-changed', payload: { saving: true } });
    try {
      if ((await onDelete(selectedPolygonIndex)) === false) return;
      const nextPolygonIndex = (selectedPolygonIndex + 1) % polygonCount;
      dispatch({ type: 'polygon-selected', payload: { index: selectedPolygonIndex === polygonCount - 1 ? 0 : selectedPolygonIndex, points: polygons[nextPolygonIndex] } });
    } finally {
      dispatch({ type: 'saving-changed', payload: { saving: false } });
    }
  }, [canNavigatePolygons, onDelete, polygonCount, polygons, selectedPolygonIndex]);
  const handleClose = useCallback<NonNullable<DialogProps['onClose']>>(() => {
    if (saving) return;
    onClose();
  }, [onClose, saving]);
  const setZoom = useCallback((zoom: number) => dispatch({ type: 'zoom-changed', payload: { zoom } }), []);

  return {
    canSubmit,
    canNavigatePolygons,
    canvasRef,
    handleClose,
    handleDoubleClick,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    deletePolygon,
    saving,
    selectNextPolygon,
    selectPreviousPolygon,
    setZoom,
    submit,
    undo,
    zoom
  };
};

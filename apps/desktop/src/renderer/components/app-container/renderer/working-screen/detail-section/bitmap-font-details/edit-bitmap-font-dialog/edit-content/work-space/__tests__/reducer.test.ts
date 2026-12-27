import { expect, test } from '@jest/globals';

import { INITIAL_WORKSPACE, workspaceReducer } from '../reducer';

test('successive drag events use the latest zoom and keep the atlas within bounds', () => {
  const zoomed = workspaceReducer(INITIAL_WORKSPACE, { type: 'scale', canvas: 'atlas', scale: 2 });
  const drag = { type: 'pan', canvas: 'atlas', offsetX: 12, offsetY: -400 } as const;
  const moved = workspaceReducer(workspaceReducer(zoomed, drag), drag);
  expect(moved.atlas).toEqual({ scale: 2, offsetX: 12, offsetY: -256 });
  expect(moved.preview).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
});

test('preview zoom stays anchored at the pointer and allows unrestricted panning', () => {
  const zoomed = workspaceReducer(INITIAL_WORKSPACE, { type: 'zoom', canvas: 'preview', factor: 2, x: 40, y: 20 });
  expect(zoomed.preview).toEqual({ scale: 2, offsetX: -20, offsetY: -10 });
  const moved = workspaceReducer(zoomed, { type: 'pan', canvas: 'preview', offsetX: 800, offsetY: 0 });
  expect(moved.preview.offsetX).toBe(380);
  expect(moved.atlas).toBe(INITIAL_WORKSPACE.atlas);
});

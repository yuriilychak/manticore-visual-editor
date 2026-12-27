import { expect, test } from '@jest/globals';

import { editReducer, INITIAL_STATE } from '../reducer';

test('a failed save keeps the loaded editor ready for another attempt', () => {
  const ready = editReducer(INITIAL_STATE, { type: 'ready' });
  const saving = editReducer(ready, { type: 'save' });
  const failed = editReducer(saving, { type: 'error', message: 'Save failed' });
  expect(failed).toEqual({ ...ready, error: 'Save failed' });
  expect(editReducer(failed, { type: 'save' })).toEqual(saving);
});

test('font edits accumulate until applied without changing the loaded draft', () => {
  const loaded = editReducer(INITIAL_STATE, {
    type: 'loaded',
    effects: null,
    fontDraft: { size: 16, lineHeight: 20, sizeRange: [12, 24], composit: false, variationSettings: {}, dirty: false }
  });
  const resized = editReducer(loaded, { type: 'changeFont', change: [32, 'fontSize'] });
  expect(resized.fontDraft?.sizeRange).toEqual([32, 32]);
  const min = editReducer(resized, { type: 'changeFont', change: [18, 'minSize'] });
  const max = editReducer(min, { type: 'changeFont', change: [48, 'maxSize'] });
  const height = editReducer(max, { type: 'changeFont', change: [36, 'lineHeight'] });
  const composit = editReducer(height, { type: 'changeFont', change: [true, 'composit'] });
  const edited = editReducer(composit, { type: 'changeFont', change: [{ wght: 500 }, 'variationSettings'] });
  expect(edited.fontDraft).toEqual({
    size: 32,
    lineHeight: 36,
    sizeRange: [18, 48],
    composit: true,
    variationSettings: { wght: 500 },
    dirty: true
  });
  expect(editReducer(edited, { type: 'applyFont' }).fontDraft).toEqual({ ...edited.fontDraft, dirty: false });
  expect(loaded.fontDraft?.sizeRange).toEqual([12, 24]);
});

test('workspace actions preserve sidebar state and charset focus preserves the viewport', () => {
  const moved = editReducer(INITIAL_STATE, { type: 'pan', canvas: 'atlas', offsetX: 10, offsetY: 0 });
  expect(moved.workspace.atlas.offsetX).toBe(10);
  expect(moved.workspace.preview).toBe(INITIAL_STATE.workspace.preview);
  expect(editReducer(moved, { type: 'focusGroup', name: 'Latin' }).workspace).toBe(moved.workspace);
});

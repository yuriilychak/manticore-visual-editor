import { expect, test } from '@jest/globals';

import { editReducer, INITIAL_STATE } from '../reducer';

test('a failed save keeps the loaded editor ready for another attempt', () => {
  const project = { name: 'UI', fonts: [], data: null };
  const loaded = editReducer(INITIAL_STATE, { type: 'loaded', project });
  const ready = editReducer(loaded, { type: 'ready' });
  const saving = editReducer(ready, { type: 'save' });
  const failed = editReducer(saving, { type: 'error', message: 'Save failed' });
  expect(failed).toEqual({ ...ready, error: 'Save failed' });
  expect(editReducer(failed, { type: 'save' })).toEqual(saving);
});

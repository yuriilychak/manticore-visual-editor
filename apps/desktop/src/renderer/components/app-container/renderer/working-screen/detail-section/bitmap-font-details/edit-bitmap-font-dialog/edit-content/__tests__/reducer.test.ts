import { expect, test } from '@jest/globals';

import { editReducer, INITIAL_STATE } from '../reducer';

test('a failed save keeps the loaded editor ready for another attempt', () => {
  const ready = editReducer(INITIAL_STATE, { type: 'ready' });
  const saving = editReducer(ready, { type: 'save' });
  const failed = editReducer(saving, { type: 'error', message: 'Save failed' });
  expect(failed).toEqual({ ...ready, error: 'Save failed' });
  expect(editReducer(failed, { type: 'save' })).toEqual(saving);
});

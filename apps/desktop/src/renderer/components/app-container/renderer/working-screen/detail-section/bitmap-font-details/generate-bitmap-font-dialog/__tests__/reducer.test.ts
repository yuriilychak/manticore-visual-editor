import { expect, test } from '@jest/globals';

import { createGenerationState, generationReducer } from '../reducer';

test('reopening after generation clears the elapsed time, error and progress', () => {
  const started = createGenerationState(1000);
  const tick = generationReducer(started, { type: 'tick', now: 3400 });
  expect(tick.seconds).toBe(2);
  const progress = generationReducer(tick, { type: 'progress', stage: 'Encoding', progress: 50 });
  const failed = generationReducer(progress, { type: 'error', message: 'Failed' });
  expect(failed).toMatchObject({ seconds: 2, progress: 50, error: 'Failed' });
  expect(createGenerationState(4000)).toMatchObject({ seconds: 0, progress: 0, error: null });
});

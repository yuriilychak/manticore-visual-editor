import assert from 'node:assert/strict';
import test from 'node:test';

import { FontResources } from '../resources';

test('detached measurement callbacks reuse base renders only within their own session', async (t) => {
  const { measure, pool } = new FontResources(() => null);
  const other = new FontResources(() => null);
  t.mock.method(pool, 'run', async () => new Map());
  t.mock.method(other.pool, 'run', async () => new Map());
  const fontFor = t.mock.fn(() => ({ fonts: [], size: 24, lineHeight: 1, sharp: 0 }));
  const unchanged = new Set<string>();

  await measure([], 'A', fontFor, 1);
  await measure([], 'A', fontFor, 1, undefined, unchanged);
  assert.equal(fontFor.mock.callCount(), 1);

  await other.measure([], 'A', fontFor, 1, undefined, unchanged);
  assert.equal(fontFor.mock.callCount(), 2);
});

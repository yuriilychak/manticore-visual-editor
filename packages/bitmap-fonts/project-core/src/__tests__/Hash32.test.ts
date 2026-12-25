import assert from 'node:assert/strict';
import test from 'node:test';

import { Hash32 } from '../Hash32';

test('streamed glyph identities preserve the saved atlas hash across independent instances', () => {
  const streamed = new Hash32();
  const whole = new Hash32();
  const metrics = { xOffset: 0, yOffset: 0, xAdvance: 0 };
  streamed.beginArray(6);
  streamed.add(405660127);
  streamed.add(true);
  streamed.add([]);
  streamed.add(undefined);
  streamed.add(metrics);
  streamed.beginArray(2);
  whole.add([
    405660127,
    true,
    [],
    undefined,
    metrics,
    [
      ['𐊀', 'text'],
      ['A', undefined]
    ]
  ]);
  streamed.beginArray(2);
  streamed.add('𐊀');
  streamed.add('text');
  streamed.beginArray(2);
  streamed.add('A');
  streamed.add(undefined);
  assert.equal(streamed.digest(), 3917280068);
  assert.equal(streamed.digest(), whole.digest());
});

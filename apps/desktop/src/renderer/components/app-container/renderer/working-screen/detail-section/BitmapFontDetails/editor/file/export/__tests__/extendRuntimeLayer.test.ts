import { expect, test } from '@jest/globals';

import { extendRuntimeLayer } from '../extendRuntimeLayer';

test('includes one transparent atlas edge pixel without changing render offsets', () => {
  const layer = { kind: 'fill' as const, x: 12, y: 20, width: 5, height: 7, xOffset: 3, yOffset: -2 };
  expect(extendRuntimeLayer(layer)).toEqual({
    ...layer,
    x: 11,
    y: 19,
    width: 7,
    height: 9
  });
});

import { expect, test } from '@jest/globals';

import { pathDoSharp } from '../../font-core-utils';
import type { AdaptedPath } from '../../types';

test('snaps endpoints and control points relative to each axis offset', () => {
  const path: AdaptedPath = {
    strokeWidth: 0,
    getBoundingBox: () => ({ x1: 0, y1: 0, x2: 2, y2: 2 }),
    commands: [
      { type: 'M', x: 0, y: 0 },
      { type: 'L', x: 1, y: 1 },
      { type: 'Q', x1: 1, y1: 1, x: 2, y: 2 },
      { type: 'C', x1: 2, y1: 2, x2: 1, y2: 1, x: 0, y: 0 },
      { type: 'Z' }
    ]
  };

  pathDoSharp(path, 50, 2, 0.5, -0.5);

  expect(path.commands).toEqual([
    { type: 'M', x: -0.25, y: 0.25 },
    { type: 'L', x: 1.25, y: 0.75 },
    { type: 'Q', x1: 1.25, y1: 0.75, x: 1.75, y: 2.25 },
    { type: 'C', x1: 1.75, y1: 2.25, x2: 1.25, y2: 0.75, x: -0.25, y: 0.25 },
    { type: 'Z' }
  ]);
});

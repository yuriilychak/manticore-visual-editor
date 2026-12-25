import { expect, test } from '@jest/globals';

import { GlyphItem } from '../../GlyphItem';

test('visibility and edges follow grid placement and trimmed bounds', () => {
  const cell = new GlyphItem({
    letter: 'A',
    width: 8,
    height: 12,
    fontWidth: 9,
    fontHeight: 14,
    trimOffsetTop: 0,
    trimOffsetLeft: 0
  });
  expect(cell.visible).toBe(true);
  expect(cell.right).toBe(8);
  expect(cell.bottom).toBe(12);
  Object.assign(cell, { canvasX: 16, canvasY: 20, width: 5, height: 7 });
  expect(cell.right).toBe(21);
  expect(cell.bottom).toBe(27);
  cell.width = 0;
  expect(cell.visible).toBe(false);
  cell.width = 5;
  cell.height = 0;
  expect(cell.visible).toBe(false);
});

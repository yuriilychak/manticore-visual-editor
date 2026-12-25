import { expect, test } from '@jest/globals';
import type { Glyph } from 'fontkit';

import { FontkitGlyphAdapter } from '../../FontkitGlyphAdapter';

const bbox = { minX: -10, minY: -20, maxX: 30, maxY: 40 };
const glyph = {
  id: 1,
  codePoints: [0x10041, 65],
  name: 'sample',
  advanceWidth: 50,
  bbox,
  path: {
    bbox,
    toSVG: () => '',
    commands: [
      { command: 'moveTo', args: [-10, -20] },
      { command: 'lineTo', args: [30, 40] },
      { command: 'quadraticCurveTo', args: [10, 20, 30, 40] },
      { command: 'bezierCurveTo', args: [0, 0, 10, 20, 30, 40] },
      { command: 'closePath', args: [] }
    ]
  }
} as Glyph;

test('scales glyph commands and bounds into canvas coordinates', () => {
  const adapted = new FontkitGlyphAdapter(glyph, 1000);
  expect(adapted.unicode).toBe(0x10041);
  const path = adapted.getPath(4, 8, 100);
  expect(path.commands).toEqual([
    { type: 'M', x: 3, y: 10 },
    { type: 'L', x: 7, y: 4 },
    { type: 'Q', x1: 5, y1: 6, x: 7, y: 4 },
    { type: 'C', x1: 4, y1: 8, x2: 5, y2: 6, x: 7, y: 4 },
    { type: 'Z' }
  ]);
  expect(path.getBoundingBox()).toEqual({ x1: 3, y1: 4, x2: 7, y2: 10 });
  path.commands.length = 0;
  expect(adapted.getPath(4, 8, 100).commands).toHaveLength(5);
});

test('an unmapped glyph with no ink has zero bounds at any origin', () => {
  const empty = new FontkitGlyphAdapter(
    {
      ...glyph,
      codePoints: [],
      path: { ...glyph.path, commands: [] },
      bbox: { ...glyph.bbox, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    },
    1000
  );
  expect(empty.unicode).toBeUndefined();
  expect(empty.getPath(4, 8, 100).getBoundingBox()).toEqual({ x1: 0, y1: 0, x2: 0, y2: 0 });
});

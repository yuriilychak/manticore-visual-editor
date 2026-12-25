import { expect, test } from '@jest/globals';
import type { AdaptedFont } from '@snowb/font-core';

import { resolveGlyphFont } from '../../glyphRenderHelper';
import type { FontRenderConfig } from '../../types';

test('resolveGlyphFont returns null without a matching font and selects an available fallback', () => {
  const font: FontRenderConfig = { fonts: [], size: 24, lineHeight: 1, sharp: 0 };
  expect(resolveGlyphFont('A', font)).toBeNull();

  const primary = { charToGlyphIndex: (letter: string) => (letter === 'C' ? 2 : 0) } as AdaptedFont;
  const fallback = { charToGlyphIndex: (letter: string) => (letter === 'A' ? 1 : 0) } as AdaptedFont;
  font.fonts.push({ opentype: primary }, { opentype: fallback });
  expect(resolveGlyphFont('B', font)).toBeNull();
  expect(resolveGlyphFont('C', font)).toBe(primary);
  expect(resolveGlyphFont('A', font)).toBe(fallback);
});

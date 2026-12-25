import { expect, jest, test } from '@jest/globals';
import { create, type Font } from 'fontkit';

import { FontkitFontAdapter } from '../../FontkitFontAdapter';

jest.mock('fontkit', () => ({ create: jest.fn() }));

test('shares glyph lookups within one font and caches variations independently of axis order', () => {
  const glyph = { id: 7, codePoints: [65], advanceWidth: 500 };
  const glyphForCodePoint = jest.fn(() => glyph);
  const getVariation = jest.fn(() => ({
    unitsPerEm: 1000,
    glyphForCodePoint: () => ({ ...glyph, advanceWidth: 600 })
  }));
  jest.mocked(create).mockReturnValueOnce({ unitsPerEm: 1000, glyphForCodePoint, getVariation } as unknown as Font);
  const bytes = new Uint8Array([1, 2, 3]).subarray(1);
  const font = FontkitFontAdapter.create(bytes);
  expect(jest.mocked(create).mock.calls[0][0]).toBe(bytes);
  expect(font.charToGlyph('A').unicode).toBe(65);
  expect(font.charToGlyphIndex('A')).toBe(7);
  expect(font.getAdvanceWidth('A', 20)).toBe(10);
  expect(glyphForCodePoint).toHaveBeenCalledTimes(1);

  const bold = font.getVariation({ wght: 700, wdth: 100 });
  expect(font.getVariation({ wdth: 100, wght: 700 })).toBe(bold);
  expect(getVariation).toHaveBeenCalledTimes(1);
  expect(bold.getAdvanceWidth('A', 20)).toBe(12);
  expect(font.getAdvanceWidth('A', 20)).toBe(10);
});

test('keeps usable metrics and named instances when axis metadata is missing', () => {
  jest.mocked(create).mockReturnValueOnce({
    ascent: 800,
    descent: -200,
    get variationAxes() {
      throw new Error('Missing axis name');
    },
    namedVariations: { Bold: { wght: 700 } },
    getGlyph: (id: number) => ({ codePoints: id ? [id] : [], advanceWidth: 500 }),
    layout: (pair: string) => ({ positions: pair === 'AV' ? [{ xAdvance: 460 }] : [] })
  } as unknown as Font);
  const buffer = new ArrayBuffer(8);
  const font = FontkitFontAdapter.create(buffer);
  expect(jest.mocked(create).mock.calls[0][0].buffer).toBe(buffer);
  expect(font.tables.hhea).toEqual({ ascent: 800, descent: -200, lineGap: 0 });
  expect(font.variationAxes).toEqual([]);
  expect(font.variationInstances).toEqual([{ name: 'Bold', coordinates: { wght: 700 } }]);
  expect(font.getKerningValue(65, 86)).toBe(-40);
  expect(font.getKerningValue(65, 0)).toBe(0);
  expect(font.getKerningValue(65, 65)).toBe(0);
});

test('rejects a collection before reading single-font metrics', () => {
  jest.mocked(create).mockReturnValueOnce({ type: 'TTC', fonts: [], getFont: () => null });
  expect(() => FontkitFontAdapter.create(new Uint8Array())).toThrow('Expected a single font');
});

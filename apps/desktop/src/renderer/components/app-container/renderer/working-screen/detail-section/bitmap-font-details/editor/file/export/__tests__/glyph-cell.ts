import { jest } from '@jest/globals';

const { GlyphItem } = jest.requireActual<typeof import('@snowb/font-renderer')>('@snowb/font-renderer');

export function glyphCell(letter: string, size: number, trimOffsetLeft = 0, trimOffsetTop = 0) {
  return new GlyphItem({
    letter,
    width: size,
    height: size,
    fontWidth: size,
    fontHeight: size,
    trimOffsetLeft,
    trimOffsetTop
  });
}

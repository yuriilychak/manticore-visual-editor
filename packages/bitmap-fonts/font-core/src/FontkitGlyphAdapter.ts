import type { Glyph } from 'fontkit';

import { FontkitPathAdapter } from './FontkitPathAdapter';
import type { AdaptedGlyph, AdaptedPath } from './types';

export class FontkitGlyphAdapter implements AdaptedGlyph {
  readonly #glyph: Glyph;
  readonly #unitsPerEm: number;
  unicode: number | undefined;

  constructor(glyph: Glyph, unitsPerEm: number) {
    this.#glyph = glyph;
    this.#unitsPerEm = unitsPerEm;
    this.unicode = glyph.codePoints?.[0];
  }

  getPath(x: number, y: number, fontSize: number): AdaptedPath {
    return new FontkitPathAdapter(this.#glyph, x, y, fontSize / this.#unitsPerEm);
  }
}

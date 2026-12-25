import { create as fontkitCreate, type Font, type Glyph } from 'fontkit';

import { FontkitGlyphAdapter } from './FontkitGlyphAdapter';
import type { AdaptedFont, AdaptedGlyph } from './types';

export class FontkitFontAdapter implements AdaptedFont {
  readonly #font: Font;
  readonly #glyphs = new Map<number, Glyph>();
  readonly #variations = new Map<string, FontkitFontAdapter>();

  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  readonly tables: AdaptedFont['tables'];
  readonly names: AdaptedFont['names'];
  readonly variationAxes: AdaptedFont['variationAxes'];
  readonly variationInstances: AdaptedFont['variationInstances'];

  static create(buffer: ArrayBuffer | Uint8Array): AdaptedFont {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const font = fontkitCreate(bytes);
    if ('fonts' in font) throw new Error('Expected a single font, received a font collection.');
    return new FontkitFontAdapter(font);
  }

  private constructor(font: Font) {
    this.#font = font;
    this.unitsPerEm = font.unitsPerEm;
    this.ascender = font.ascent;
    this.descender = font.descent;
    this.variationAxes = this.#readAxes();
    this.variationInstances = this.#readInstances();

    const { hhea, post, 'OS/2': os2 } = font;
    this.tables = {
      hhea: {
        ascent: hhea?.ascent ?? font.ascent,
        descent: hhea?.descent ?? font.descent,
        lineGap: hhea?.lineGap ?? font.lineGap ?? 0
      },
      os2: os2 ? { usWeightClass: os2.usWeightClass, fsSelection: os2.fsSelection } : undefined,
      post: post
        ? {
            underlinePosition: post.underlinePosition ?? 0,
            underlineThickness: post.underlineThickness ?? 0
          }
        : undefined
    };
    const records = font.name?.records;
    this.names = {
      postScriptName: records?.postScriptName,
      fontFamily: records?.fontFamily,
      fullName: records?.fullName,
      fontSubfamily: records?.fontSubfamily
    };
  }

  charToGlyph(letter: string): AdaptedGlyph {
    const cp = letter.codePointAt(0) ?? 0;
    const glyph = cp === 0 ? this.#font.getGlyph(0) : this.#glyph(cp);
    return new FontkitGlyphAdapter(glyph, this.#font.unitsPerEm);
  }

  charToGlyphIndex(letter: string): number {
    const cp = letter.codePointAt(0);
    return cp === undefined ? 0 : this.#glyph(cp).id;
  }

  getAdvanceWidth(letter: string, fontSize: number): number {
    const cp = letter.codePointAt(0);
    return cp === undefined ? 0 : this.#glyph(cp).advanceWidth * (fontSize / this.#font.unitsPerEm);
  }

  getKerningValue(leftIndex: number, rightIndex: number): number {
    // Fontkit shapes the pair, so complex scripts may include additional positioning adjustments.
    try {
      const left = this.#font.getGlyph(leftIndex);
      const right = this.#font.getGlyph(rightIndex);
      if (!left?.codePoints?.length || !right?.codePoints?.length) return 0;
      const pair = String.fromCodePoint(left.codePoints[0], right.codePoints[0]);
      const first = this.#font.layout(pair).positions?.[0];
      return first ? first.xAdvance - left.advanceWidth : 0;
    } catch {
      return 0;
    }
  }

  getVariation(coordinates: Record<string, number>): AdaptedFont {
    const key = Object.keys(coordinates)
      .sort()
      .map((tag) => `${tag}:${coordinates[tag]}`)
      .join(',');
    let variation = this.#variations.get(key);
    if (!variation) {
      variation = new FontkitFontAdapter(this.#font.getVariation(coordinates));
      this.#variations.set(key, variation);
    }
    return variation;
  }

  #glyph(codePoint: number) {
    let glyph = this.#glyphs.get(codePoint);
    if (!glyph) {
      glyph = this.#font.glyphForCodePoint(codePoint);
      this.#glyphs.set(codePoint, glyph);
    }
    return glyph;
  }

  // Missing name records can make fontkit throw for axes and instances independently.
  #readAxes(): AdaptedFont['variationAxes'] {
    try {
      const axes: AdaptedFont['variationAxes'] = [];
      for (const [tag, axis] of Object.entries(this.#font.variationAxes ?? {})) {
        if (!axis) continue;
        axes.push({
          tag,
          name: axis.name || tag,
          minValue: axis.min,
          defaultValue: axis.default,
          maxValue: axis.max
        });
      }
      return axes;
    } catch {
      return [];
    }
  }

  #readInstances(): AdaptedFont['variationInstances'] {
    try {
      const instances: AdaptedFont['variationInstances'] = [];
      for (const [name, coordinates] of Object.entries(this.#font.namedVariations ?? {})) {
        if (coordinates) instances.push({ name, coordinates });
      }
      return instances;
    } catch {
      return [];
    }
  }
}

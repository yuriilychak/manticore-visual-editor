import type { FontStyleConfig } from './types';

export class CanvasFontStringBuilder {
  static readonly #DEFAULT_SIZE = '16px';
  static readonly #DEFAULT_FAMILY = 'Arial, sans-serif';
  static readonly #CSS_UNITS = [
    'px',
    'em',
    'rem',
    'pt',
    'pc',
    'in',
    'cm',
    'mm',
    'ex',
    'ch',
    'vw',
    'vh',
    'vmin',
    'vmax',
    '%'
  ] as const;

  readonly #config: FontStyleConfig;

  constructor(config: FontStyleConfig = {}) {
    this.#config = config;
  }

  /** Assemble the CSS font shorthand in the order required by canvas. */
  build(): string {
    const { fontStyle, fontVariant, fontWeight, fontFamily } = this.#config;
    const parts: string[] = [];

    if (fontStyle && fontStyle !== 'normal') parts.push(fontStyle);
    if (fontVariant && fontVariant !== 'normal') parts.push(fontVariant);
    if (fontWeight != null && fontWeight !== 'normal' && fontWeight !== 400) {
      parts.push(String(fontWeight));
    }

    const size = this.#fontSize();
    const height = this.#lineHeight();
    const family = typeof fontFamily === 'string' ? fontFamily.trim() : '';
    parts.push(height ? `${size}/${height}` : size, family || CanvasFontStringBuilder.#DEFAULT_FAMILY);
    return parts.join(' ');
  }

  #fontSize(): string {
    const { fontSize } = this.#config;
    if (typeof fontSize === 'number') return fontSize > 0 ? `${fontSize}px` : CanvasFontStringBuilder.#DEFAULT_SIZE;
    if (typeof fontSize !== 'string') return CanvasFontStringBuilder.#DEFAULT_SIZE;

    const size = fontSize.trim();
    return parseFloat(size) > 0 && CanvasFontStringBuilder.#CSS_UNITS.some((unit) => size.endsWith(unit))
      ? size
      : CanvasFontStringBuilder.#DEFAULT_SIZE;
  }

  #lineHeight(): string | null {
    const { lineHeight } = this.#config;
    if (typeof lineHeight === 'number') return lineHeight > 0 ? String(lineHeight) : null;
    if (typeof lineHeight !== 'string') return null;

    const height = lineHeight.trim();
    return /^(\d*\.?\d+)(px|em|rem|%)?$/.test(height) ? height : null;
  }
}

import type { Font } from 'fontkit'

// Fontkit v2 accepts browser byte views and exposes these additional font tables.
declare module 'fontkit' {
  function create(buffer: Uint8Array, postscriptName?: string): Font | FontCollection

  interface Font {
    name?: { records: Partial<AdaptedFont['names']> }
    post?: AdaptedFont['tables']['post']
    namedVariations: Partial<Record<string, Record<string, number>>>
  }
}

export type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export type PathCommand =
  | { type: 'M'; x: number; y: number }
  | { type: 'L'; x: number; y: number }
  | { type: 'Q'; x1: number; y1: number; x: number; y: number }
  | {
      type: 'C'
      x1: number
      y1: number
      x2: number
      y2: number
      x: number
      y: number
    }
  | { type: 'Z' }

export interface AdaptedPath {
  commands: PathCommand[]
  getBoundingBox(): { x1: number; y1: number; x2: number; y2: number }
  strokeWidth: number
}

export interface AdaptedGlyph {
  unicode: number | undefined
  getPath(x: number, y: number, fontSize: number): AdaptedPath
}

export interface AdaptedFont {
  unitsPerEm: number
  ascender: number
  descender: number
  tables: {
    // Missing hhea values fall back to the font metrics.
    hhea: { ascent: number; descent: number; lineGap: number }
    // os2/post may be absent if the font lacks these tables
    os2: Pick<Font['OS/2'], 'usWeightClass' | 'fsSelection'> | undefined
    post: { underlinePosition: number; underlineThickness: number } | undefined
  }
  names: {
    postScriptName: Record<string, string> | undefined
    fontFamily: Record<string, string> | undefined
    fullName: Record<string, string> | undefined
    fontSubfamily: Record<string, string> | undefined
  }

  charToGlyph(letter: string): AdaptedGlyph
  charToGlyphIndex(letter: string): number
  getAdvanceWidth(letter: string, fontSize: number): number
  getKerningValue(leftIndex: number, rightIndex: number): number

  // Variable font
  getVariation(coordinates: Record<string, number>): AdaptedFont
  variationAxes: {
    tag: string
    name: string
    minValue: number
    defaultValue: number
    maxValue: number
  }[]
  variationInstances: { name: string; coordinates: Record<string, number> }[]
}

export type NativeFace = Pick<AdaptedFont, 'unitsPerEm' | 'ascender' | 'descender' | 'variationAxes' | 'variationInstances'> & {
  nativeId: number
  family: string
  tables: Pick<AdaptedFont['tables'], 'hhea'>
}
export type FontReference = AdaptedFont | NativeFace

/**
 * Font style configuration interface
 * Based on CSS font property specification: https://developer.mozilla.org/en-US/docs/Web/CSS/font
 */
export interface FontStyleConfig {
  /** Font style - default: 'normal' */
  fontStyle?: 'normal' | 'italic' | 'oblique'
  /** Font variant - default: 'normal' */
  fontVariant?: 'normal' | 'small-caps'
  /** Font weight - default: 'normal'. CSS Fonts Level 4: 1-1000 */
  fontWeight?: 'normal' | 'bold' | 'lighter' | 'bolder' | number | string
  /** Font size - required, supports number (px) or CSS length string */
  fontSize?: string | number
  /** Line height - optional, used in combination with fontSize */
  lineHeight?: string | number
  /** Font family - required */
  fontFamily?: string
}

export interface FontBaselines {
  middle: number
  hanging: number
  top: number
  alphabetic: number
  ideographic: number
  bottom: number
  lineHeight: number
}

export interface FontBaselinesFromCanvas {
  middle: number
  hanging: number
  top: number
  alphabetic: number
  ideographic: number
  bottom: number
  lineHeight: number
}

export interface CanvasFontStyle {
  fontFamily: string
  fontSize: number
}

export interface LetterSize {
  letter: string
  width: number
  height: number
  fontWidth: number
  fontHeight: number
  trimOffsetTop: number
  trimOffsetLeft: number
}

export type MeasureTextConfig = FontStyleConfig & {
  variationSettings?: Record<string, number>
  fontStretch?: string
}

export interface VariationCssProps {
  fontWeight?: number
  fontStyle?: 'normal' | 'italic' | 'oblique'
  fontStretch?: string
  remainingSettings: Record<string, number>
}

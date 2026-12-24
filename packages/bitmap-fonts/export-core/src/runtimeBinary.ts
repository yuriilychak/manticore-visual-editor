export type RuntimeLayerKind = 'fill' | 'outline' | 'shadow' | 'innerShadow' | 'image'

export interface RuntimeLayer {
  kind: RuntimeLayerKind
  x: number
  y: number
  width: number
  height: number
  xOffset: number
  yOffset: number
}

export interface RuntimeGlyphLevel {
  advance: number
  xOffset: number
  yOffset: number
  layers: RuntimeLayer[]
}

export interface RuntimeGlyph {
  codePoint: number
  binaryId: number
  levels: RuntimeGlyphLevel[]
  kerning: Array<{ target: number; amount: number }>
}

export interface RuntimeFont {
  name: string
  composit: boolean
  baseSize: number
  minSize: number
  maxSize: number
  lineHeights: number[]
  letterSpacing?: number
  sideBinaryIds: number[]
  glyphs: RuntimeGlyph[]
}

export interface RuntimeFontBinaries {
  main: Uint8Array
  sides: Array<{ id: number; data: Uint8Array }>
}

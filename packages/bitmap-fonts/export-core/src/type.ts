import type { AdaptedFont } from '@snowb/font-core'

export interface MetricData {
  xAdvance: number
  xOffset: number
  yOffset: number
}

export interface ExportLayoutData {
  page: number
  padding: number
  spacing: number
  packWidth?: number
  packHeight?: number
}

export interface ExportFontData {
  mainFamily: string
  opentype: AdaptedFont | null
  size: number
  lineHeight: number
  top: number
  alphabetic: number
  variationSettings?: Record<string, number>
}

export interface BMFontInfo {
  face: string
  size: number
  bold: number
  italic: number
  charset: string
  unicode: number
  stretchH: number
  smooth: number
  aa: number
  padding: number[]
  spacing: number[]
  outline?: number // BMFont v2+ outline thickness
}

export interface BMFontCommon {
  lineHeight: number
  base: number
  scaleW: number
  scaleH: number
  pages: number
  packed: number
  xFpBits?: number
  alphaChnl?: number // BMFont v3+ alpha channel info
  redChnl?: number // BMFont v3+ red channel info
  greenChnl?: number // BMFont v3+ green channel info
  blueChnl?: number // BMFont v3+ blue channel info
}

export interface BMFontPage {
  id: number
  file: string
}

export interface BMFontChar {
  letter: string
  id: number
  x: number
  y: number
  width: number
  height: number
  xoffset: number
  yoffset: number
  xadvance: number
  page: number
  chnl: number
}

export interface BMFontChars {
  count: number
  list: BMFontChar[]
}

export interface BMFontKerning {
  first: number
  second: number
  amount: number
}

export interface BMFontKernings {
  count: number
  list: BMFontKerning[]
}

export interface BMFontMetadata {
  generatorName: string
  generatorVersion: string
  generatorUrl: string
  generatedAt: string
  formatVersion: number
  characterCount: number
  kerningPairCount: number
  fontFamily: string
  fontSize: number
  padding: number
  spacing: number
}

export interface BMFont {
  version?: number
  metadata?: BMFontMetadata
  info: BMFontInfo
  common: BMFontCommon
  pages: BMFontPage[]
  chars: BMFontChars
  kernings: BMFontKernings
}

export type OutputType = string

export type OutputExt = string

export type OutputExts = OutputExt[]

export interface ExportOptions {
  pixelFormat?: string
  blur?: boolean
  includeTextures?: boolean
  extended?: boolean
}

export type FontToContent = (
  fontInfo: BMFont,
  options?: ExportOptions,
) => string | Uint8Array

export interface ExportFile {
  name: string
  content: string | Uint8Array
}

export interface ExportContext {
  project: ExportProjectData
  bmfont: BMFont
  fontName: string
  fileName: string
  options?: ExportOptions
}

export interface ExportFilesResult {
  files: ExportFile[]
  includePng?: boolean
}

export type FontToFiles = (context: ExportContext) => ExportFilesResult

export interface Output {
  type: OutputType
  exts: OutputExts
  getContent?: FontToContent
  getFiles?: FontToFiles
  includePng?: boolean
  supportsPixelFormat?: boolean
  supportsBlur?: boolean
  supportsTextures?: boolean
  supportsExtended?: boolean
}

export interface ConfigItem extends Omit<Output, 'exts'> {
  id: string
  ext: string
}

/**
 * Glyph data for export (unified type for both font and image glyphs)
 */
export interface ExportGlyphData {
  type?: 'text' | 'image'
  letter: string
  groupYOffset?: number
  x: number
  y: number
  page: number
  width: number
  height: number
  fontWidth: number
  trimOffsetTop: number
  trimOffsetLeft: number
  adjustMetric: MetricData
  kerning: Record<string, number>
  layers?: CompositeGlyphLayer[]
}

export interface CompositeGlyphLayer {
  effect: 'fill' | 'stroke' | 'shadow' | 'innerShadow' | 'image'
  sprite: number
  page: number
  x: number
  y: number
  width: number
  height: number
  xOffset: number
  yOffset: number
  color?: string
  blend?: 'normal' | 'additive' | 'overlay'
}

/**
 * Project data structure for export functions (toBmfInfo and exportFile)
 */
export interface ExportProjectData {
  name: string
  outputFont?: { size: number; lineHeight: number; sizeRange?: [number, number] }
  glyphFonts?: Array<{ text: string; size: number; opentype: AdaptedFont | null }>
  style: {
    font: ExportFontData
  }
  layout: ExportLayoutData
  globalAdjustMetric: MetricData
  glyphList: ExportGlyphData[]
  ui: {
    width: number
    height: number
  }
  packCanvases: Array<HTMLCanvasElement | OffscreenCanvas> | null
}

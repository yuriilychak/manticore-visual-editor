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
  effects?: Map<CompositeGlyphEffect, CompositeGlyphLayer[]>
}

export enum CompositeGlyphEffect {
  Fill = 0,
  Stroke = 1,
  Shadow = 2,
  InnerShadow = 3,
  Image = 4
}

export interface CompositeGlyphLayer {
  sprite: number
  x: number
  y: number
  width: number
  height: number
  xOffset: number
  yOffset: number
}

/**
 * Rendered project data used by the runtime font generator and preview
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

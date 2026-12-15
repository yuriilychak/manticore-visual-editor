import type { AdaptedFont } from '@snowb/font-core'

export interface FillRenderConfig {
  type: number
  color: string
  gradient: { type: number; angle: number; palette: Array<{ offset: number; color: string }> }
  patternTexture: { repetition: string; scale: number }
  patternImage?: HTMLImageElement | null
}

export interface StrokeRenderConfig extends FillRenderConfig {
  width: number
  lineCap: CanvasLineCap
  lineJoin: CanvasLineJoin
  strokeType: 0 | 1 | 2
}

export interface ShadowData {
  color: string
  blur: number
  offsetX: number
  offsetY: number
}

export interface FontRenderConfig {
  fonts: Array<{
    opentype: AdaptedFont
    variationAxes?: Array<{ tag: string; defaultValue: number }>
  }>
  size: number
  lineHeight: number
  sharp: number
  family?: string
  variationSettings?: Record<string, number>
}

export interface GlyphRenderConfig {
  font: FontRenderConfig
  fill: FillRenderConfig
  stroke?: StrokeRenderConfig
  shadow?: ShadowData
  innerShadow?: ShadowData
  noTrim?: boolean
}

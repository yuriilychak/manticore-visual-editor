/**
 * Legend State types for glyph and project management
 */
import type { MetricData } from '@snowb/font-engine/style'

export type GlyphType = 'text' | 'image'

/**
 * Core glyph data structure
 * Optimized for Legend State fine-grained reactivity
 */
export interface GlyphData {
  // Identity
  letter: string
  type: GlyphType

  // Position (high-frequency updates during packing)
  x: number
  y: number
  page: number

  // Dimensions
  width: number
  height: number
  fontWidth: number
  fontHeight: number

  // Trim offsets
  trimOffsetTop: number
  trimOffsetLeft: number

  // Canvas position for font glyphs
  canvasX: number
  canvasY: number

  // Kerning data (Record instead of Map for Legend State proxy compatibility)
  kerning: Record<string, number>

  // Metric adjustments
  adjustMetric: MetricData
}

export type CanvasSource = HTMLCanvasElement | OffscreenCanvas

/**
 * Image glyph specific data
 */
export interface ImageGlyphData extends GlyphData {
  type: 'image'
  selected: boolean
  pendingApply?: boolean
  scale: number
  effectFlags: number
  rawSource: CanvasSource | null
  source: CanvasSource | null
  naturalWidth: number
  naturalHeight: number
  naturalTrimOffsetLeft: number
  naturalTrimOffsetTop: number

  // Stable unique ID for React key (assigned at creation time)
  uid: string

  // File info
  fileName?: string
  filePath?: string
  fileType?: string

  // Image data
  src?: string // Object URL for the image
  buffer?: ArrayBuffer // Original file buffer
}

/**
 * Font glyph specific data
 */
export interface FontGlyphData extends GlyphData {
  type: 'text'
}

/**
 * Glyph info update payload
 * Used when glyph rendering completes
 */
export interface GlyphInfoUpdate {
  letter: string
  width: number
  height: number
  fontWidth: number
  fontHeight: number
  trimOffsetTop: number
  trimOffsetLeft: number
  canvasX: number
  canvasY: number
}

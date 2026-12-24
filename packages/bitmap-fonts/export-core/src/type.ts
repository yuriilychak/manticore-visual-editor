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

export interface CompositeGlyphLayerData {
  sprite: number
  x: number
  y: number
  width: number
  height: number
  xOffset: number
  yOffset: number
}

export class CompositeGlyphLayer {
  private readonly values = new Uint16Array(9)
  private readonly view = new DataView(this.values.buffer)

  constructor(data: CompositeGlyphLayerData) {
    this.sprite = data.sprite
    this.x = data.x
    this.y = data.y
    this.width = data.width
    this.height = data.height
    this.xOffset = data.xOffset
    this.yOffset = data.yOffset
  }

  private setWord(index: number, value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff)
      throw new RangeError('Composite glyph layer value is outside Uint16 range')
    this.values[index] = value
  }

  get sprite(): number {
    return this.values[0]
  }
  set sprite(value: number) {
    this.setWord(0, value)
  }
  get x(): number {
    return this.values[1]
  }
  set x(value: number) {
    this.setWord(1, value)
  }
  get y(): number {
    return this.values[2]
  }
  set y(value: number) {
    this.setWord(2, value)
  }
  get width(): number {
    return this.values[3]
  }
  set width(value: number) {
    this.setWord(3, value)
  }
  get height(): number {
    return this.values[4]
  }
  set height(value: number) {
    this.setWord(4, value)
  }
  get xOffset(): number {
    return this.view.getFloat32(10, true)
  }
  set xOffset(value: number) {
    this.view.setFloat32(10, value, true)
  }
  get yOffset(): number {
    return this.view.getFloat32(14, true)
  }
  set yOffset(value: number) {
    this.view.setFloat32(14, value, true)
  }

  toObject(): CompositeGlyphLayerData {
    return {
      sprite: this.sprite,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      xOffset: this.xOffset,
      yOffset: this.yOffset
    }
  }

  clone(): CompositeGlyphLayer {
    return new CompositeGlyphLayer(this.toObject())
  }
}

/**
 * Rendered project data used by the runtime font generator and preview
 */
export interface ExportProjectData {
  /** Live source revision, excluded from persisted cache keys. */
  sourceRevision?: number
  runtimeMetrics?: ReadonlyMap<string, { advance: number; xOffset: number; yOffset: number }>
  /** The shared base-size pairs include manual and source-font contributions. */
  runtimeKerning?: {
    baseSize: number
    pairs: ReadonlyMap<number, ReadonlyMap<number, number>>
  }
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

/** Browser API for the Rust-generated MSDF WebAssembly module. */
import init, { Msdfgen } from './generated/msdfgen.js'

export type DistanceFieldType = 'sdf' | 'psdf' | 'msdf' | 'mtsdf'
export type FillRule = 'nonzero' | 'evenodd'
export type ColoringStrategy = 'simple' | 'inktrap' | 'distance'
export type ErrorCorrectionMode =
  | 'edge-priority'
  | 'disabled'
  | 'indiscriminate'

interface RustFont {
  font_metrics(): Float64Array
  glyph_info(unicode: number): Float64Array
  generate(
    unicode: number, type: number, width: number, height: number, range: number,
    scaleX: number, scaleY: number, translateX: number, translateY: number,
    angleThreshold: number, coloringStrategy: number, seed: number,
    overlapSupport: boolean, errorCorrectionMode: number, scanlinePass: boolean,
    fillRule: number,
  ): Uint8Array
  free(): void
}

let loaded = false
let loadingPromise: Promise<void> | null = null

export async function ensureMsdfgenLoaded(): Promise<void> {
  if (loaded) return
  if (loadingPromise) return loadingPromise

  loadingPromise = init().then(() => {
    loaded = true
  }).catch((error: unknown) => {
    loadingPromise = null
    throw error
  })
  return loadingPromise
}

/** Drops the loader state. Existing handles remain valid until freed. */
export function deinitMsdfgen(): void {
  loaded = false
  loadingPromise = null
}

export interface FontHandle {
  instance: RustFont | null
}

export function loadFont(buffer: ArrayBuffer): FontHandle {
  if (!loaded) {
    throw new Error('msdfgen: WASM module not loaded — call ensureMsdfgenLoaded() first')
  }
  return { instance: new Msdfgen(new Uint8Array(buffer)) as RustFont }
}

export function freeFont(handle: FontHandle): void {
  handle.instance?.free()
  handle.instance = null
}

export interface FontMetrics {
  emSize: number
  ascender: number
  descender: number
  lineHeight: number
  underlineY: number
  underlineThickness: number
}

export function getFontMetrics(fontHandle: FontHandle): FontMetrics | null {
  const values = fontHandle.instance?.font_metrics()
  if (!values || values.length !== 6) return null
  return {
    emSize: values[0], ascender: values[1], descender: values[2],
    lineHeight: values[3], underlineY: values[4], underlineThickness: values[5],
  }
}

export interface GlyphBounds { left: number; bottom: number; right: number; top: number }
export interface GlyphInfo { advance: number; bounds: GlyphBounds }

export function getGlyphInfo(fontHandle: FontHandle, unicode: number): GlyphInfo | null {
  const values = fontHandle.instance?.glyph_info(unicode)
  if (!values || values.length !== 5) return null
  return {
    advance: values[0],
    bounds: { left: values[1], bottom: values[2], right: values[3], top: values[4] },
  }
}

export interface GenerateMsdfConfig {
  type: DistanceFieldType
  width: number
  height: number
  range: number
  scale: { x: number; y: number }
  translate: { x: number; y: number }
  angleThreshold?: number
  overlapSupport?: boolean
  seed?: number
  scanlinePass?: boolean
  fillRule?: FillRule
  coloringStrategy?: ColoringStrategy
  errorCorrection?: ErrorCorrectionMode
}

export function generateMsdfWasm(
  fontHandle: FontHandle,
  unicode: number,
  config: GenerateMsdfConfig,
): ImageData | null {
  const font = fontHandle.instance
  if (!font || config.width <= 0 || config.height <= 0 || config.width > 8192 || config.height > 8192) {
    return null
  }

  const type: Record<DistanceFieldType, number> = { sdf: 0, psdf: 1, msdf: 2, mtsdf: 3 }
  const coloring: Record<ColoringStrategy, number> = { simple: 0, inktrap: 1, distance: 2 }
  const correction: Record<ErrorCorrectionMode, number> = {
    disabled: 0, indiscriminate: 1, 'edge-priority': 2,
  }
  const pixels = font.generate(
    unicode, type[config.type], config.width, config.height, config.range,
    config.scale.x, config.scale.y, config.translate.x, config.translate.y,
    config.angleThreshold ?? 3.0, coloring[config.coloringStrategy ?? 'simple'],
    config.seed ?? 0, config.overlapSupport ?? true,
    correction[config.errorCorrection ?? 'edge-priority'], config.scanlinePass ?? false,
    config.fillRule === 'evenodd' ? 1 : 0,
  )
  if (pixels.length !== config.width * config.height * 4) return null

  const imageData = new ImageData(config.width, config.height)
  imageData.data.set(pixels)
  return imageData
}

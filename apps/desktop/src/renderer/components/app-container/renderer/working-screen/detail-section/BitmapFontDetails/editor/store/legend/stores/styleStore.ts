/**
 * Style Store - Legend State implementation
 *
 * Manages all style-related state including:
 * - Font configuration (family, size, baselines)
 * - Fill configuration (solid, gradient, pattern)
 * - Stroke configuration
 * - Shadow configuration
 * - Background color
 */
import { batch, observable, opaqueObject } from '@legendapp/state'
import {
  type FillData,
  FillType,
  type GradientData,
  GradientType,
  type MetricData,
  type PatternTextureData,
  type ShadowData,
  type StrokeData,
} from 'src/types/style'
import type { VariationAxis, VariationInstance } from 'src/types/variableFont'
import { base64ToArrayBuffer } from 'src/file/conversion/bufferUtils'
import { createAdaptedFont, type AdaptedFont } from '@snowb/font-core'
import {
  getFontBaselinesFromCanvas,
  getFontBaselinesFromMetrics,
} from '@snowb/font-core'
import { FontCache } from '@snowb/browser-core'
import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from '../fontSizeLimits'

import { createFillSetters, resetPatternImages } from './styleSetterFactory'

// ============================================================================
// Re-export shared types for backward compatibility
// ============================================================================

export {
  FillType,
  GradientType,
  type FillData,
  type GradientData,
  type GradientPaletteItem,
  type MetricData,
  type PatternTextureData,
  type Repetition,
  type ShadowData,
  type StrokeData,
} from 'src/types/style'
export type { GradientColor } from 'src/types/style'
export type { VariationAxis, VariationInstance } from 'src/types/variableFont'

// ============================================================================
// Store-specific Type Definitions
// ============================================================================

export interface FontResource {
  font: ArrayBuffer
  family: string
  sourceName?: string
  sourceIndex?: number
  opentype: AdaptedFont
  variationAxes?: VariationAxis[]
  variationInstances?: VariationInstance[]
}

export interface FontData {
  fonts: FontResource[]
  size: number
  lineHeight: number
  middle: number
  hanging: number
  top: number
  alphabetic: number
  ideographic: number
  bottom: number
  sharp: number
  variationSettings: Record<string, number>
}

export interface StyleData {
  font: FontData
  fill: FillData
  useStroke: boolean
  stroke: StrokeData
  useShadow: boolean
  shadow: ShadowData
  useInnerShadow: boolean
  innerShadow: ShadowData
}

export interface StyleStoreState {
  style: StyleData
  globalAdjustMetric: MetricData
  outputFont: { size: number; lineHeight: number; sizeRange: [number, number]; composit: boolean }
}

// ============================================================================
// Default Values
// ============================================================================

const DEFAULT_FAMILY = 'sans-serif'

const DEFAULT_IMAGE_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIAQMAAAD+wSzIAAAABlBMVEX////MzMw46qqDAAAADklEQVQI12Pgh8IPEAgAEeAD/Xk4HBcAAAAASUVORK5CYII='

function createDefaultGradient(): GradientData {
  return {
    type: GradientType.LINEAR,
    angle: 0,
    palette: [
      { offset: 0, color: 'rgba(255,255,255,1)', id: 1 },
      { offset: 1, color: 'rgba(0,0,0,1)', id: 2 },
    ],
  }
}

function createDefaultPatternTexture(): PatternTextureData {
  return {
    buffer: base64ToArrayBuffer(DEFAULT_IMAGE_BASE64),
    src: '',
    repetition: 'repeat',
    scale: 1,
  }
}

function createDefaultFill(): FillData {
  return {
    type: FillType.SOLID,
    color: '#000000',
    gradient: createDefaultGradient(),
    patternTexture: createDefaultPatternTexture(),
  }
}

function createDefaultStroke(): StrokeData {
  return {
    ...createDefaultFill(),
    width: 1,
    scaleWithFont: false,
    lineCap: 'round',
    lineJoin: 'round',
    strokeType: 0,
  }
}

function createDefaultShadow(): ShadowData {
  return {
    color: '#000000',
    blur: 1,
    offsetX: 1,
    offsetY: 1,
    scaleWithFont: false,
  }
}

function createDefaultFont(): FontData {
  return {
    fonts: [],
    size: DEFAULT_FONT_SIZE,
    lineHeight: 1.25,
    middle: 0,
    hanging: 0,
    top: 0,
    alphabetic: 0,
    ideographic: 0,
    bottom: 0,
    sharp: 80,
    variationSettings: {},
  }
}

function createDefaultMetric(): MetricData {
  return {
    xAdvance: 0,
    xOffset: 0,
    yOffset: 0,
  }
}

function createDefaultStyle(): StyleData {
  return {
    font: createDefaultFont(),
    fill: createDefaultFill(),
    useStroke: false,
    stroke: createDefaultStroke(),
    useShadow: false,
    shadow: createDefaultShadow(),
    useInnerShadow: false,
    innerShadow: createDefaultShadow(),
  }
}

// ============================================================================
// Store State
// ============================================================================

export const styleStore$ = observable<StyleStoreState>({
  style: createDefaultStyle(),
  globalAdjustMetric: createDefaultMetric(),
  outputFont: { size: DEFAULT_FONT_SIZE, lineHeight: 30, sizeRange: [DEFAULT_FONT_SIZE, DEFAULT_FONT_SIZE], composit: false },
})

// Track whether lineHeight has been manually set by the user.
// When false, updateBaselines() will auto-update lineHeight from font metrics.
let lineHeightManuallySet = false

// ============================================================================
// Font Management
// ============================================================================

/**
 * Get main font resource
 */
export function getMainFont(): FontResource | null {
  const fonts = styleStore$.style.font.fonts.get()
  return fonts.length > 0 ? fonts[0] : null
}

/**
 * Get main font family
 */
export function getMainFamily(): string {
  const mainFont = getMainFont()
  return mainFont ? mainFont.family : DEFAULT_FAMILY
}

/**
 * Get combined font family string
 */
export function getFontFamily(): string {
  const fonts = styleStore$.style.font.fonts.get()
  return (
    fonts.map((fontResource) => `"${fontResource.family}"`).join(',') ||
    DEFAULT_FAMILY
  )
}

/**
 * Get adapted font instance
 */
export function getOpentype(): AdaptedFont | null {
  const mainFont = getMainFont()
  return mainFont ? mainFont.opentype : null
}

/**
 * Get min baseline
 */
export function getMinBaseLine(): number {
  const font = styleStore$.style.font.get()
  const min = Math.min(
    font.middle,
    font.hanging,
    font.top,
    font.alphabetic,
    font.ideographic,
    font.bottom,
  )
  return Number.isNaN(Number(min)) ? 0 : min
}

/**
 * Get max baseline
 */
export function getMaxBaseLine(): number {
  const font = styleStore$.style.font.get()
  const max = Math.max(
    font.middle,
    font.hanging,
    font.top,
    font.alphabetic,
    font.ideographic,
    font.bottom,
  )
  return Number.isNaN(Number(max)) ? font.size : max
}

/**
 * Update font baselines
 */
export function updateBaselines(): void {
  const mainFont = getMainFont()
  const size = styleStore$.style.font.size.get()
  const family = getFontFamily()

  let bls
  if (mainFont?.opentype) {
    bls = getFontBaselinesFromMetrics(mainFont.opentype, size)
  } else {
    bls = getFontBaselinesFromCanvas('Ag', {
      fontFamily: family,
      fontSize: size,
    })
  }

  batch(() => {
    // Only auto-update lineHeight if the user hasn't manually set it
    if (!lineHeightManuallySet) {
      styleStore$.style.font.lineHeight.set(bls.lineHeight)
    }
    styleStore$.style.font.middle.set(bls.middle)
    styleStore$.style.font.hanging.set(bls.hanging)
    styleStore$.style.font.top.set(bls.top)
    styleStore$.style.font.alphabetic.set(bls.alphabetic)
    styleStore$.style.font.ideographic.set(bls.ideographic)
    styleStore$.style.font.bottom.set(bls.bottom)
  })
}

/**
 * Add a font
 */
export async function addFont(
  fontBuffer: ArrayBuffer,
  source?: { name: string; index: number },
): Promise<void> {
  const opentype: AdaptedFont = createAdaptedFont(fontBuffer)

  const { names } = opentype
  const parsedFamily =
    names.fullName?.[Object.keys(names.fullName ?? {})[0]] ||
    names.postScriptName?.[Object.keys(names.postScriptName ?? {})[0]] ||
    names.fontFamily?.[Object.keys(names.fontFamily ?? {})[0]]

  if (!parsedFamily) {
    throw new Error('Font has no identifiable name.')
  }

  const fonts = styleStore$.style.font.fonts.get()
  // Attached assets may contain the same internal family name. Give each face
  // a distinct browser family so both remain available to the selector and renderer.
  const family = source ? `${parsedFamily} [asset ${source.index}]` : parsedFamily
  const hasFont = fonts.some((fontResource) => fontResource.family === family)

  if (hasFont) {
    throw new Error('Font already exists.')
  }

  // Variable font axes and instances are natively available from the adapter
  const variationAxes =
    opentype.variationAxes.length > 0 ? opentype.variationAxes : undefined
  const variationInstances =
    opentype.variationInstances.length > 0
      ? opentype.variationInstances
      : undefined

  // Build default variation settings from axis defaults
  const defaultVariationSettings: Record<string, number> = {}
  if (variationAxes) {
    for (const axis of variationAxes) {
      defaultVariationSettings[axis.tag] = axis.defaultValue
    }
  }

  const isVariable = !!variationAxes
  await FontCache.instance.load(family, fontBuffer, isVariable)

  // Re-check after async operation to prevent concurrent duplicates.
  const currentFonts = styleStore$.style.font.fonts.get()
  if (currentFonts.find((f) => f.family === family)) {
    throw new Error('Font already exists.')
  }

  styleStore$.style.font.fonts.set([
    ...currentFonts,
    {
      font: opaqueObject(fontBuffer),
      family,
      sourceName: source?.name,
      sourceIndex: source?.index,
      opentype: opaqueObject(opentype),
      variationAxes,
      variationInstances,
    },
  ])

  // Only set variation settings for the first font; fallback fonts don't change variation
  if (currentFonts.length === 0) {
    styleStore$.style.font.variationSettings.set(defaultVariationSettings)
  }

  updateBaselines()
}

export function selectMainFont(family: string): void {
  const fonts = styleStore$.style.font.fonts.get()
  const selectedIndex = fonts.findIndex((font) => font.family === family)
  if (selectedIndex <= 0) return

  const selected = fonts[selectedIndex]
  const fallbacks = fonts
    .filter((_, index) => index !== selectedIndex)
    .sort((a, b) => (a.sourceIndex ?? Infinity) - (b.sourceIndex ?? Infinity))
  styleStore$.style.font.fonts.set([
    selected,
    ...fallbacks,
  ])

  const defaults: Record<string, number> = {}
  for (const axis of selected.variationAxes ?? []) {
    defaults[axis.tag] = axis.defaultValue
  }
  styleStore$.style.font.variationSettings.set(defaults)
  updateBaselines()
}

/**
 * Set font size
 */
export function setFontSize(size: number): void {
  styleStore$.style.font.size.set(Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size))))
  updateBaselines()
}

export function setOutputFontSize(size: number): void {
  const next = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size)))
  batch(() => {
    styleStore$.outputFont.size.set(next)
    styleStore$.outputFont.sizeRange.set([next, next])
  })
}

export function setCompositFont(composit: boolean): void {
  styleStore$.outputFont.composit.set(composit)
}

export function setOutputLineHeight(lineHeight: number): void {
  styleStore$.outputFont.lineHeight.set(Math.max(1, Math.round(lineHeight)))
}

export function setFontSizeRange(range: [number, number]): void {
  const size = styleStore$.outputFont.size.get()
  const min = Math.max(MIN_FONT_SIZE, Math.min(size, Math.round(range[0])))
  const max = Math.max(size, Math.min(MAX_FONT_SIZE, Math.round(range[1])))
  styleStore$.outputFont.sizeRange.set([min, max])
}

/**
 * Set line height
 */
export function setLineHeight(lineHeight: number): void {
  lineHeightManuallySet = true
  styleStore$.style.font.lineHeight.set(lineHeight)
}

/**
 * Set sharp (font rendering sharpness)
 */
export function setSharp(sharp: number): void {
  styleStore$.style.font.sharp.set(sharp)
}

/**
 * Set variation settings for variable fonts
 */
export function setVariationSettings(settings: Record<string, number>): void {
  styleStore$.style.font.variationSettings.set(settings)
}

/**
 * Set a single variation axis value
 */
export function setVariationAxisValue(tag: string, value: number): void {
  styleStore$.style.font.variationSettings[tag].set(value)
}

// ============================================================================
// Fill & Stroke Management (via factory — DRY)
// ============================================================================

const fillSetters = createFillSetters(styleStore$.style.fill, 'fill')
const strokeFillSetters = createFillSetters(styleStore$.style.stroke, 'stroke')

// Fill setters
export const setFillType = fillSetters.setType
export const setFillColor = fillSetters.setColor
export const setGradientType = fillSetters.setGradientType
export const setGradientAngle = fillSetters.setGradientAngle
export const addGradientColor = fillSetters.addGradientColor
export const updateGradientPalette = fillSetters.updateGradientPalette
export const setPatternImage = fillSetters.setPatternImage
export const setPatternRepetition = fillSetters.setPatternRepetition
export const setPatternScale = fillSetters.setPatternScale

// Stroke-specific setters
export function setUseStroke(useStroke: boolean): void {
  styleStore$.style.useStroke.set(useStroke)
}

export function setStrokeWidth(width: number): void {
  styleStore$.style.stroke.width.set(width)
}

export function setStrokeScaleWithFont(enabled: boolean): void {
  styleStore$.style.stroke.scaleWithFont.set(enabled)
}

export function setStrokeLineCap(lineCap: CanvasLineCap): void {
  styleStore$.style.stroke.lineCap.set(lineCap)
}

export function setStrokeLineJoin(lineJoin: CanvasLineJoin): void {
  styleStore$.style.stroke.lineJoin.set(lineJoin)
}

// Stroke fill setters (delegate to factory)
export const setStrokeFillType = strokeFillSetters.setType
export const setStrokeColor = strokeFillSetters.setColor
export const setStrokeGradientType = strokeFillSetters.setGradientType
export const setStrokeGradientAngle = strokeFillSetters.setGradientAngle
export const addStrokeGradientColor = strokeFillSetters.addGradientColor
export const updateStrokeGradientPalette =
  strokeFillSetters.updateGradientPalette
export const setStrokePatternImage = strokeFillSetters.setPatternImage
export const setStrokePatternRepetition = strokeFillSetters.setPatternRepetition
export const setStrokePatternScale = strokeFillSetters.setPatternScale

// ============================================================================
// Shadow Management
// ============================================================================

/**
 * Set use shadow
 */
export function setUseShadow(useShadow: boolean): void {
  styleStore$.style.useShadow.set(useShadow)
}

/**
 * Set shadow color
 */
export function setShadowColor(color: string): void {
  styleStore$.style.shadow.color.set(color)
}

/**
 * Set shadow blur
 */
export function setShadowBlur(blur: number): void {
  styleStore$.style.shadow.blur.set(blur)
}

export function setShadowScaleWithFont(enabled: boolean): void {
  styleStore$.style.shadow.scaleWithFont.set(enabled)
}

/**
 * Set shadow offset X
 */
export function setShadowOffsetX(offsetX: number): void {
  styleStore$.style.shadow.offsetX.set(offsetX)
}

/**
 * Set shadow offset Y
 */
export function setShadowOffsetY(offsetY: number): void {
  styleStore$.style.shadow.offsetY.set(offsetY)
}

/**
 * Set shadow offset
 */
export function setShadowOffset(offsetX: number, offsetY: number): void {
  batch(() => {
    styleStore$.style.shadow.offsetX.set(offsetX)
    styleStore$.style.shadow.offsetY.set(offsetY)
  })
}

// ============================================================================
// Inner Shadow Management
// ============================================================================

export function setUseInnerShadow(useInnerShadow: boolean): void {
  styleStore$.style.useInnerShadow.set(useInnerShadow)
}

export function setInnerShadowColor(color: string): void {
  styleStore$.style.innerShadow.color.set(color)
}

export function setInnerShadowBlur(blur: number): void {
  styleStore$.style.innerShadow.blur.set(blur)
}

export function setInnerShadowScaleWithFont(enabled: boolean): void {
  styleStore$.style.innerShadow.scaleWithFont.set(enabled)
}

export function setInnerShadowOffsetX(offsetX: number): void {
  styleStore$.style.innerShadow.offsetX.set(offsetX)
}

export function setInnerShadowOffsetY(offsetY: number): void {
  styleStore$.style.innerShadow.offsetY.set(offsetY)
}

export function setInnerShadowOffset(offsetX: number, offsetY: number): void {
  batch(() => {
    styleStore$.style.innerShadow.offsetX.set(offsetX)
    styleStore$.style.innerShadow.offsetY.set(offsetY)
  })
}

// ============================================================================
// Background Color Management
// ============================================================================

// ============================================================================
// Global Adjust Metric Management
// ============================================================================

/**
 * Set global adjust metric xAdvance
 */
export function setGlobalXAdvance(xAdvance: number): void {
  styleStore$.globalAdjustMetric.xAdvance.set(xAdvance)
}

/**
 * Set global adjust metric xOffset
 */
export function setGlobalXOffset(xOffset: number): void {
  styleStore$.globalAdjustMetric.xOffset.set(xOffset)
}

/**
 * Set global adjust metric yOffset
 */
export function setGlobalYOffset(yOffset: number): void {
  styleStore$.globalAdjustMetric.yOffset.set(yOffset)
}

// ============================================================================
// Store Initialization / Reset
// ============================================================================

/**
 * Initialize style store with data
 */
export function initializeStyleStore(data: Partial<StyleStoreState>): void {
  // Reset lineHeight manual flag; if saved data has a lineHeight value,
  // treat it as a user-set value to preserve it across baseline updates
  lineHeightManuallySet = data.style?.font?.lineHeight !== undefined

  batch(() => {
    if (data.style) {
      // Deep merge style data
      const currentStyle = styleStore$.style.get()
      const newStyle = { ...currentStyle, ...data.style }

      // Merge nested objects
      if (data.style.font) {
        newStyle.font = { ...currentStyle.font, ...data.style.font }
      }
      if (data.style.fill) {
        newStyle.fill = { ...currentStyle.fill, ...data.style.fill }
        if (data.style.fill.gradient) {
          newStyle.fill.gradient = {
            ...currentStyle.fill.gradient,
            ...data.style.fill.gradient,
          }
        }
        if (data.style.fill.patternTexture) {
          newStyle.fill.patternTexture = {
            ...currentStyle.fill.patternTexture,
            ...data.style.fill.patternTexture,
          }
        }
      }
      if (data.style.stroke) {
        newStyle.stroke = { ...currentStyle.stroke, ...data.style.stroke }
        if (data.style.stroke.gradient) {
          newStyle.stroke.gradient = {
            ...currentStyle.stroke.gradient,
            ...data.style.stroke.gradient,
          }
        }
        if (data.style.stroke.patternTexture) {
          newStyle.stroke.patternTexture = {
            ...currentStyle.stroke.patternTexture,
            ...data.style.stroke.patternTexture,
          }
        }
      }
      newStyle.stroke.strokeType = 0
      if (data.style.shadow) {
        newStyle.shadow = { ...currentStyle.shadow, ...data.style.shadow }
      }
      if (data.style.innerShadow) {
        newStyle.innerShadow = {
          ...currentStyle.innerShadow,
          ...data.style.innerShadow,
        }
      }
      styleStore$.style.set(newStyle)
    }

    if (data.globalAdjustMetric) {
      styleStore$.globalAdjustMetric.set({
        ...styleStore$.globalAdjustMetric.get(),
        ...data.globalAdjustMetric,
      })
    }

    if (data.outputFont) {
      styleStore$.outputFont.set({ ...styleStore$.outputFont.get(), ...data.outputFont })
    }

  })

  // Load pattern texture image if buffer exists
  const buffer = styleStore$.style.fill.patternTexture.buffer.get()
  if (buffer && buffer.byteLength > 0) {
    setPatternImage(buffer)
  }
}

/**
 * Reset style store to default values
 */
export function resetStyleStore(): void {
  // Release Object URLs before resetting to prevent memory leaks
  const fillSrc = styleStore$.style.fill.patternTexture.src.get()
  if (fillSrc) URL.revokeObjectURL(fillSrc)
  const strokeSrc = styleStore$.style.stroke.patternTexture.src.get()
  if (strokeSrc) URL.revokeObjectURL(strokeSrc)

  lineHeightManuallySet = false
  resetPatternImages()

  batch(() => {
    styleStore$.style.set(createDefaultStyle())
    styleStore$.globalAdjustMetric.set(createDefaultMetric())
    styleStore$.outputFont.set({ size: DEFAULT_FONT_SIZE, lineHeight: 30, sizeRange: [DEFAULT_FONT_SIZE, DEFAULT_FONT_SIZE], composit: false })
  })
}

/**
 * Get style store snapshot for serialization
 */
export function getStyleSnapshot(): StyleStoreState {
  return styleStore$.get()
}

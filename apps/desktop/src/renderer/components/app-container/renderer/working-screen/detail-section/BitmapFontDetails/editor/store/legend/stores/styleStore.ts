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
  type AdaptedFont,
  getFontBaselinesFromCanvas,
  getFontBaselinesFromMetrics,
} from '@snowb/font-core'
import type { FontData, FontResource, StyleData } from '@snowb/font-engine'
import {
  type FillData,
  FillType,
  type GradientData,
  GradientType,
  type MetricData,
  type PatternTextureData,
  type ShadowData,
  type StrokeData,
} from '@snowb/font-engine/style'
import { engine } from 'src/engine'
import { base64ToArrayBuffer } from 'src/utils/bufferUtils'

import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from '../fontSizeLimits'

import { createFillSetters, resetPatternImages } from './styleSetterFactory'

// ============================================================================
// Re-export shared types for backward compatibility
// ============================================================================

export type { GradientColor } from '@snowb/font-engine/style'
export {
  type FillData,
  FillType,
  type GradientData,
  type GradientPaletteItem,
  GradientType,
  type MetricData,
  type PatternTextureData,
  type Repetition,
  type ShadowData,
  type StrokeData,
} from '@snowb/font-engine/style'
export type { VariationAxis, VariationInstance } from '@snowb/font-engine/variableFont'

// ============================================================================
// Store-specific Type Definitions
// ============================================================================

export type { FontData, FontResource, StyleData } from '@snowb/font-engine'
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
  const { font, opentype, family, variationAxes, variationInstances, defaultVariationSettings } =
    await engine().fonts.load(fontBuffer, source?.index)
  // Another concurrent load may already have published the family.
  const currentFonts = styleStore$.style.font.fonts.get()
  if (currentFonts.find((f) => f.family === family)) {
    throw new Error('Font already exists.')
  }

  styleStore$.style.font.fonts.set([
    ...currentFonts,
    {
      font: opaqueObject(font),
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
 * Set variation settings for variable fonts
 */
export function setVariationSettings(settings: Record<string, number>): void {
  styleStore$.style.font.variationSettings.set(settings)
}

// ============================================================================
// Fill & Stroke Management (via factory — DRY)
// ============================================================================

const fillSetters = createFillSetters(styleStore$.style.fill, 'fill')
const strokeFillSetters = createFillSetters(styleStore$.style.stroke, 'stroke')

// Fill setters
export const setFillType = fillSetters.setType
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

// Stroke fill setters (delegate to factory)
export const setStrokeFillType = strokeFillSetters.setType
export const setStrokeGradientType = strokeFillSetters.setGradientType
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

export function setInnerShadowOffset(offsetX: number, offsetY: number): void {
  batch(() => {
    styleStore$.style.innerShadow.offsetX.set(offsetX)
    styleStore$.style.innerShadow.offsetY.set(offsetY)
  })
}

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

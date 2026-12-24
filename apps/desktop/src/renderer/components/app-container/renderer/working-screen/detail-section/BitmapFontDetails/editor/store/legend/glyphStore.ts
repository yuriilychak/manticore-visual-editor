/** Observable glyph measurements and image glyphs used by the editor. */
import { batch, observable } from '@legendapp/state'

import { DEBUG_CONFIG, PERFORMANCE_THRESHOLDS } from './config'
import type {
  CanvasSource,
  FontGlyphData,
  GlyphInfoUpdate,
  ImageGlyphData,
} from './types'

// ============================================================================
// Module-level DOM element storage
// HTMLCanvasElement is kept outside the observable to avoid Legend State
// "[legend-state] Set an HTMLElement into state" warnings.
// ============================================================================

let _packCanvases: CanvasSource[] = []

export function getPackCanvases(): CanvasSource[] {
  return _packCanvases
}

// ============================================================================
// Store State
// ============================================================================

/**
 * Main glyph store - observable state
 */
export const glyphStore$ = observable({
  // Font glyphs indexed by letter
  glyphs: {} as Record<string, FontGlyphData>,

  // Image glyphs array
  imageGlyphs: [] as ImageGlyphData[],

  // Packing state
  packing: {
    isPacking: false,
    isRenderingGlyphs: false,
    packCanvasesVersion: 0,
    previewRevision: 0,
  },

  // Invalidate cached exports when glyph data changes.
  glyphDataVersion: 0,
})

// ============================================================================
// Glyph Creation
// ============================================================================

/**
 * Create a new font glyph with default values
 */
export function createFontGlyph(letter: string): FontGlyphData {
  return {
    type: 'text' as const,
    letter,
    x: 0,
    y: 0,
    page: -1,
    width: 0,
    height: 0,
    fontWidth: 0,
    fontHeight: 0,
    trimOffsetTop: 0,
    trimOffsetLeft: 0,
    canvasX: 0,
    canvasY: 0,
    kerning: {},
    adjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
  }
}

/**
 * Generate a unique ID for image glyphs (used as stable React key).
 * Combines Date.now() with an incrementing counter to guarantee uniqueness
 * even when multiple glyphs are created within the same millisecond.
 */
let imageGlyphUidCounter = 0
export function generateImageGlyphUid(): string {
  return `img-${Date.now()}-${++imageGlyphUidCounter}`
}

/**
 * Create a new image glyph with default values
 */
export function createImageGlyph(
  letter: string,
  fileInfo?: { fileName?: string; filePath?: string; fileType?: string },
): ImageGlyphData {
  return {
    type: 'image' as const,
    letter,
    uid: generateImageGlyphUid(),
    selected: false,
    scale: 1,
    effectFlags: 0,
    rawSource: null,
    source: null,
    naturalWidth: 0,
    naturalHeight: 0,
    naturalTrimOffsetLeft: 0,
    naturalTrimOffsetTop: 0,
    x: 0,
    y: 0,
    page: -1,
    width: 0,
    height: 0,
    fontWidth: 0,
    fontHeight: 0,
    trimOffsetTop: 0,
    trimOffsetLeft: 0,
    canvasX: 0,
    canvasY: 0,
    kerning: {},
    adjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    ...fileInfo,
  }
}

// ============================================================================
// Glyph Management
// ============================================================================

/**
 * Add a font glyph to the store
 */
export function addGlyph(letter: string): FontGlyphData {
  const existing = glyphStore$.glyphs[letter].get()
  if (existing) {
    return existing
  }

  const glyph = createFontGlyph(letter)
  glyphStore$.glyphs[letter].set(glyph)
  return glyph
}

/**
 * Get a font glyph by letter
 */
export function getGlyph(letter: string): FontGlyphData | undefined {
  return glyphStore$.glyphs[letter].get()
}

// ============================================================================
// Image Glyph Management
// ============================================================================

/**
 * Find image glyph by letter
 */
export function findImageGlyph(letter: string): ImageGlyphData | undefined {
  return glyphStore$.imageGlyphs
    .get()
    .find((img) => img.letter === letter && img.selected)
}

// ============================================================================
// Batch Glyph Info Updates
// ============================================================================

/**
 * Batch update glyph rendering info
 * Used after font glyph generation completes
 */
export function batchUpdateGlyphInfo(updates: GlyphInfoUpdate[]): void {
  const startTime = DEBUG_CONFIG.logBatchUpdates ? performance.now() : 0

  batch(() => {
    updates.forEach((update) => {
      const glyph = glyphStore$.glyphs[update.letter]
      if (glyph.get()) {
        glyph.width.set(update.width)
        glyph.height.set(update.height)
        glyph.fontWidth.set(update.fontWidth)
        glyph.fontHeight.set(update.fontHeight)
        glyph.trimOffsetTop.set(update.trimOffsetTop)
        glyph.trimOffsetLeft.set(update.trimOffsetLeft)
        glyph.canvasX.set(update.canvasX)
        glyph.canvasY.set(update.canvasY)
      }
    })
    // Increment inside batch for single notification
    glyphStore$.glyphDataVersion.set(glyphStore$.glyphDataVersion.get() + 1)
  })

  if (DEBUG_CONFIG.logBatchUpdates) {
    const duration = performance.now() - startTime
    if (duration > PERFORMANCE_THRESHOLDS.BATCH_UPDATE_WARN) {
      console.warn(
        `[GlyphStore] Batch glyph info update took ${duration.toFixed(2)}ms for ${updates.length} glyphs`,
      )
    } else {
      console.log(
        `[GlyphStore] Batch glyph info update: ${updates.length} glyphs in ${duration.toFixed(2)}ms`,
      )
    }
  }
}

// ============================================================================
// Packing State Management
// ============================================================================

/**
 * Set packing state
 */
export function setPackingState(isPacking: boolean): void {
  glyphStore$.packing.isPacking.set(isPacking)
}

/**
 * Set glyph rendering state
 */
export function setRenderingState(isRendering: boolean): void {
  glyphStore$.packing.isRenderingGlyphs.set(isRendering)
}

/**
 * Set pack canvases
 */
export function setPackCanvases(canvases: CanvasSource[]): void {
  // Save and generation can still hold the previous snapshot. Drop our reference
  // without resizing its canvases while the encoders are reading their dimensions.
  _packCanvases = canvases
  glyphStore$.packing.packCanvasesVersion.set(
    glyphStore$.packing.packCanvasesVersion.get() + 1,
  )
}

// ============================================================================
// Computed Values / Selectors
// ============================================================================

/**
 * Get glyph for rendering (font or image)
 */
export function getGlyphForLetter(
  letter: string,
): FontGlyphData | ImageGlyphData | undefined {
  // Check image glyphs first (priority)
  const imageGlyph = findImageGlyph(letter)
  if (imageGlyph) {
    return imageGlyph
  }

  // Fall back to font glyph
  return getGlyph(letter)
}

/**
 * Get list of all glyphs (font + selected images)
 */
export function getGlyphList(
  text: string,
): Array<FontGlyphData | ImageGlyphData> {
  // Enabled image glyphs belong in the atlas even when their characters are
  // absent from the font's text character set.
  const imageChars = glyphStore$.imageGlyphs.get()
    .filter((image) => image.selected && image.letter)
    .map((image) => image.letter)
  const uniqueChars = [...new Set([...Array.from(` ${text}`), ...imageChars])]
  return uniqueChars
    .map((letter) => getGlyphForLetter(letter))
    .filter((g): g is FontGlyphData | ImageGlyphData => g !== undefined)
}

// ============================================================================
// Store Reset / Cleanup
// ============================================================================

/**
 * Reset glyph store to initial state
 */
export function resetGlyphStore(): void {
  _packCanvases = []

  batch(() => {
    glyphStore$.glyphs.set({})
    glyphStore$.imageGlyphs.set([])
    glyphStore$.packing.previewRevision.set(0)
    glyphStore$.packing.isPacking.set(false)
    glyphStore$.packing.isRenderingGlyphs.set(false)
    glyphStore$.packing.packCanvasesVersion.set(
      glyphStore$.packing.packCanvasesVersion.get() + 1,
    )
    glyphStore$.glyphDataVersion.set(0)
  })
}

/**
 * Increment glyph data version counter.
 * Call this when glyph data (dimensions, style) changes outside of batchUpdateGlyphInfo.
 */
export function incrementGlyphDataVersion(): void {
  glyphStore$.glyphDataVersion.set(glyphStore$.glyphDataVersion.get() + 1)
}

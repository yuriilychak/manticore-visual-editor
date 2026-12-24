/**
 * UI Store - Legend State implementation
 *
 * Manages UI-related state for the bitmap font editor:
 * - Canvas transform (scale, offset)
 * - Canvas dimensions
 * - Preview mode settings
 * - Letter selection state
 * - Packing failure state
 */
import { batch, observable } from '@legendapp/state'

// ============================================================================
// Type Definitions
// ============================================================================

export interface UiData {
  // Main canvas transform
  scale: number
  offsetX: number
  offsetY: number

  // Canvas dimensions
  width: number
  height: number

  // Preview mode
  previewText: string
  previewScale: number
  previewOffsetX: number
  previewOffsetY: number

  isDarkBg: boolean
  showBaselines: boolean

  // Selection state
  selectLetter: string
  selectNextLetter: string

  // Packing state
  packFailed: boolean

}

export interface UiStoreState {
  ui: UiData
}

// ============================================================================
// Default Values
// ============================================================================

export const DEFAULT_PREVIEW_TEXT = 'Hello World!\nHello Snow Bamboo!'

function createDefaultUi(): UiData {
  return {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    width: 512,
    height: 512,
    previewText: DEFAULT_PREVIEW_TEXT,
    previewScale: 1,
    previewOffsetX: 0,
    previewOffsetY: 0,
    isDarkBg: false,
    showBaselines: true,
    selectLetter: '',
    selectNextLetter: '',
    packFailed: false,
  }
}

// ============================================================================
// Store State
// ============================================================================

export const uiStore$ = observable<UiStoreState>({
  ui: createDefaultUi(),
})

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Constrain offset values within valid bounds
 */
const MAX_SCALE = 100

function constrainOffset(
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
  scale: number,
): { offsetX: number; offsetY: number; scale: number } {
  return {
    offsetX: Math.min(Math.max(width / -2, offsetX), width / 2),
    offsetY: Math.min(Math.max(height / -2, offsetY), height / 2),
    scale: Math.min(Math.max(scale, 0.01), MAX_SCALE),
  }
}

// ============================================================================
// Transform Actions
// ============================================================================

/**
 * Set canvas transform (scale and offset)
 */
export function setTransform(trans: {
  scale?: number
  offsetX?: number
  offsetY?: number
}): void {
  const current = uiStore$.ui.get()

  const newScale = trans.scale ?? current.scale
  const newOffsetX = trans.offsetX ?? current.offsetX
  const newOffsetY = trans.offsetY ?? current.offsetY

  const constrained = constrainOffset(
    newOffsetX,
    newOffsetY,
    current.width,
    current.height,
    newScale,
  )

  batch(() => {
    uiStore$.ui.scale.set(constrained.scale)
    uiStore$.ui.offsetX.set(constrained.offsetX)
    uiStore$.ui.offsetY.set(constrained.offsetY)
  })
}

// ============================================================================
// Preview Actions
// ============================================================================

/**
 * Set preview text
 */
export function setPreviewText(text: string): void {
  uiStore$.ui.previewText.set(text)
}

/**
 * Set dark background
 */
export function setIsDarkBg(dark: boolean): void {
  uiStore$.ui.isDarkBg.set(dark)
}

/**
 * Set show baselines
 */
export function setShowBaselines(show: boolean): void {
  uiStore$.ui.showBaselines.set(show)
}

/**
 * Set preview transform
 */
export function setPreviewTransform(trans: {
  previewScale?: number
  previewOffsetX?: number
  previewOffsetY?: number
}): void {
  batch(() => {
    if (trans.previewScale !== undefined) {
      uiStore$.ui.previewScale.set(
        Math.min(Math.max(trans.previewScale, 0.01), MAX_SCALE),
      )
    }
    if (trans.previewOffsetX !== undefined) {
      uiStore$.ui.previewOffsetX.set(trans.previewOffsetX)
    }
    if (trans.previewOffsetY !== undefined) {
      uiStore$.ui.previewOffsetY.set(trans.previewOffsetY)
    }
  })
}

// ============================================================================
// Selection Actions
// ============================================================================

/**
 * Set selected letter and optionally next letter for kerning
 */
export function setSelectLetter(letter = '', next = ''): void {
  batch(() => {
    uiStore$.ui.selectLetter.set(letter)
    uiStore$.ui.selectNextLetter.set(next)
  })
}

/**
 * Clear letter selection
 */
export function clearSelection(): void {
  batch(() => {
    uiStore$.ui.selectLetter.set('')
    uiStore$.ui.selectNextLetter.set('')
  })
}

// ============================================================================
// Packing State Actions
// ============================================================================

/**
 * Set pack failed state
 */
export function setPackFailed(packFailed: boolean): void {
  uiStore$.ui.packFailed.set(packFailed)
}

// ============================================================================
// Store Initialization / Reset
// ============================================================================

/**
 * Initialize UI store with data
 */
export function initializeUiStore(data: Partial<UiData>): void {
  const currentUi = uiStore$.ui.get()
  uiStore$.ui.set({
    ...currentUi,
    ...data,
  })
}

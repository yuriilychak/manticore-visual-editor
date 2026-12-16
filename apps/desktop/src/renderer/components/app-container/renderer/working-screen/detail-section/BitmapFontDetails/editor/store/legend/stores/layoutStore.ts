/**
 * Layout Store - Legend State implementation
 *
 * Manages layout configuration for bitmap font packing:
 * - Padding and spacing between glyphs
 * - Canvas dimensions (width, height)
 * - Packing mode (auto, fixed size, adaptive)
 * - Page count and computed pack dimensions
 */
import { batch, observable } from '@legendapp/state'

// ============================================================================
// Type Definitions
// ============================================================================

export interface LayoutData {
  // Glyph spacing configuration
  padding: number
  spacing: number

  // Target dimensions
  width: number
  height: number

  // Packing mode settings
  auto: boolean
  fixedSize: boolean

  // Multi-page support
  page: number

  // Computed pack dimensions (result of packing)
  packWidth: number
  packHeight: number
}

export interface LayoutStoreState {
  layout: LayoutData
}

// ============================================================================
// Default Values
// ============================================================================

function createDefaultLayout(): LayoutData {
  return {
    padding: 4,
    spacing: 0,
    width: 512,
    height: 512,
    auto: true,
    fixedSize: false,
    page: 1,
    packWidth: 512,
    packHeight: 512,
  }
}

// ============================================================================
// Store State
// ============================================================================

export const layoutStore$ = observable<LayoutStoreState>({
  layout: createDefaultLayout(),
})

// ============================================================================
// Layout Configuration Actions
// ============================================================================

/**
 * Set pack dimensions (computed after packing)
 */
export function setPackSize(width: number, height: number): void {
  const currentWidth = layoutStore$.layout.packWidth.get()
  const currentHeight = layoutStore$.layout.packHeight.get()

  if (currentWidth === width && currentHeight === height) {
    return
  }

  batch(() => {
    layoutStore$.layout.packWidth.set(width)
    layoutStore$.layout.packHeight.set(height)
  })
}

// ============================================================================
// Batch Updates
// ============================================================================

/**
 * Update multiple layout properties at once
 */
export function updateLayout(updates: Partial<LayoutData>): void {
  batch(() => {
    if (updates.width !== undefined) {
      layoutStore$.layout.width.set(updates.width)
    }
    if (updates.height !== undefined) {
      layoutStore$.layout.height.set(updates.height)
    }
    if (updates.packWidth !== undefined) {
      layoutStore$.layout.packWidth.set(updates.packWidth)
    }
    if (updates.packHeight !== undefined) {
      layoutStore$.layout.packHeight.set(updates.packHeight)
    }
  })
}

// ============================================================================
// Selectors
// ============================================================================

/**
 * Get current layout configuration
 */
export function getLayout(): LayoutData {
  return layoutStore$.layout.get()
}

/**
 * Get packing parameters for the packing algorithm
 */
export function getPackingParams(): {
  padding: number
  spacing: number
  width: number
  height: number
  auto: boolean
  fixedSize: boolean
  page: number
} {
  const layout = layoutStore$.layout.get()
  return {
    padding: 4,
    spacing: 0,
    width: layout.width,
    height: layout.height,
    auto: true,
    fixedSize: false,
    page: 1,
  }
}

/**
 * Get computed pack dimensions
 */
export function getPackDimensions(): { width: number; height: number } {
  return {
    width: layoutStore$.layout.packWidth.get(),
    height: layoutStore$.layout.packHeight.get(),
  }
}

// ============================================================================
// Store Initialization / Reset
// ============================================================================

/**
 * Initialize layout store with data
 */
export function initializeLayoutStore(data: Partial<LayoutData>): void {
  const currentLayout = layoutStore$.layout.get()
  layoutStore$.layout.set({
    ...currentLayout,
    ...data,
    padding: 4,
    spacing: 0,
    auto: true,
    fixedSize: false,
    page: 1,
  })
}

/**
 * Reset layout store to default values
 */
export function resetLayoutStore(): void {
  layoutStore$.layout.set(createDefaultLayout())
}

/**
 * Get layout store snapshot for serialization
 */
export function getLayoutSnapshot(): LayoutStoreState {
  return layoutStore$.get()
}

/**
 * Layout Store - Legend State implementation
 *
 * Manages layout configuration for bitmap font packing:
 * - Padding and spacing between glyphs
 * - Page count and computed pack dimensions
 */
import { batch, observable } from '@legendapp/state'

import { ATLAS_PADDING } from '../atlas-limits'

// ============================================================================
// Type Definitions
// ============================================================================

export interface LayoutData {
  // Glyph spacing configuration
  padding: number
  spacing: number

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
    padding: ATLAS_PADDING,
    spacing: 1,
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
    padding: ATLAS_PADDING,
    spacing: 1,
    page: 1,
  })
}

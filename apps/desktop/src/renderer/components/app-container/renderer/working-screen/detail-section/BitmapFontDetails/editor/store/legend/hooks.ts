import { useSelector } from '@legendapp/state/react'
import { useRef } from 'react'
import type { GradientPreset } from 'src/types/gradientPreset'

import type { GlyphGroup } from './glyphGroups'
import { glyphStore$ } from './glyphStore'
import { projectStore$ } from './projectStore'
import { gradientPresetStore$ } from './stores/gradientPresetStore'
import { type LayoutData, layoutStore$ } from './stores/layoutStore'
import {
  type FontResource,
  type MetricData,
  styleStore$,
  type StyleStoreState,
} from './stores/styleStore'
import { uiStore$ } from './stores/uiStore'
import type { FontGlyphData, ImageGlyphData } from './types'

/**
 * useSelector wrapper that uses shallow equality for object results.
 * Prevents unnecessary re-renders when selector returns new object literals
 * with identical primitive values.
 *
 * IMPORTANT: This hook is only suitable for flat objects whose values are
 * primitive types (string, number, boolean, null, undefined). It performs
 * a shallow comparison using strict equality (===) on each key, so nested
 * objects or arrays will always be treated as changed.
 */
function useSelectorShallow<T extends Record<string, unknown>>(
  selector: () => T,
): T {
  const prevRef = useRef<T | undefined>(undefined)
  const result = useSelector(selector)

  if (prevRef.current !== undefined) {
    const prev = prevRef.current
    const keys = Object.keys(result)
    if (
      keys.length === Object.keys(prev).length &&
      keys.every((key) => result[key] === prev[key])
    ) {
      return prev
    }
  }

  prevRef.current = result
  return result
}

// Glyph Hooks

export function useGlyphDataVersion(): number {
  return useSelector(() => glyphStore$.glyphDataVersion.get())
}

export function useGlyphKerning(
  letter: string | undefined,
  nextLetter: string | undefined,
): number {
  return useSelector(() => {
    if (!letter || !nextLetter) return 0
    // Image glyph first (consistent with getGlyphForLetter priority)
    const imageGlyph = glyphStore$.imageGlyphs
      .get()
      .find((img) => img.letter === letter && img.selected)
    if (imageGlyph) {
      return imageGlyph.kerning[nextLetter] ?? 0
    }
    const glyphData = glyphStore$.glyphs[letter]?.get()
    return glyphData?.kerning[nextLetter] ?? 0
  })
}

// Image Glyph Hooks

export function useImageGlyphs(): ImageGlyphData[] {
  return useSelector(() => glyphStore$.imageGlyphs.get())
}

export function useImageGlyph(index: number): ImageGlyphData | undefined {
  return useSelector(() => glyphStore$.imageGlyphs[index].get())
}

// Packing State Hooks

export function useIsPacking(): boolean {
  return useSelector(() => glyphStore$.packing.isPacking.get())
}

export function useIsRenderingGlyphs(): boolean {
  return useSelector(() => glyphStore$.packing.isRenderingGlyphs.get())
}

export function usePreviewRevision(): number {
  return useSelector(() => glyphStore$.packing.previewRevision.get())
}

// Project State Hooks

export function useCurrentProject(): {
  id: number
  name: string
  text: string
} {
  return useSelector(() => projectStore$.current.get())
}

export function useGlyphGroups(): GlyphGroup[] {
  return useSelector(() => projectStore$.glyphGroups.get())
}

// Combined Hooks

export function useGlyphForLetter(
  letter: string,
): FontGlyphData | ImageGlyphData | undefined {
  return useSelector(() => {
    // Read glyphDataVersion to ensure re-render when glyph properties change
    // (e.g. adjustMetric, kerning) — without this, useSelector may skip
    // re-render if the returned object reference is unchanged
    glyphStore$.glyphDataVersion.get()
    const imageGlyph = glyphStore$.imageGlyphs
      .get()
      .find((img) => img.letter === letter && img.selected)
    if (imageGlyph) {
      // Spread to create a new reference — Legend State's .get() on arrays
      // returns mutable element references, causing useSelector's === check
      // to miss deep property changes (e.g. adjustMetric, kerning)
      return { ...imageGlyph }
    }
    return glyphStore$.glyphs[letter].get()
  })
}

// Style Hooks

export function useFontBaselines(): {
  middle: number
  hanging: number
  top: number
  alphabetic: number
  ideographic: number
  bottom: number
} {
  return useSelectorShallow(() => ({
    middle: styleStore$.style.font.middle.get(),
    hanging: styleStore$.style.font.hanging.get(),
    top: styleStore$.style.font.top.get(),
    alphabetic: styleStore$.style.font.alphabetic.get(),
    ideographic: styleStore$.style.font.ideographic.get(),
    bottom: styleStore$.style.font.bottom.get(),
  }))
}

export function useFontSize(): number {
  return useSelector(() => styleStore$.style.font.size.get())
}

export function useOutputFont(): StyleStoreState['outputFont'] {
  return useSelector(() => styleStore$.outputFont.get())
}

export function useFontResources(): FontResource[] {
  return useSelector(() => styleStore$.style.font.fonts.get())
}

export function useGlobalAdjustMetric(): MetricData {
  return useSelector(() => styleStore$.globalAdjustMetric.get())
}

// Layout Hooks

export function useLayout(): LayoutData {
  return useSelector(() => layoutStore$.layout.get())
}

// UI Hooks

export function useScale(): number {
  return useSelector(() => uiStore$.ui.scale.get())
}

export function usePreviewScale(): number {
  return useSelector(() => uiStore$.ui.previewScale.get())
}

export function usePreviewText(): string {
  return useSelector(() => uiStore$.ui.previewText.get())
}

export function useSelectLetter(): {
  selectLetter: string
  selectNextLetter: string
} {
  return useSelectorShallow(() => ({
    selectLetter: uiStore$.ui.selectLetter.get(),
    selectNextLetter: uiStore$.ui.selectNextLetter.get(),
  }))
}

export function usePackFailed(): boolean {
  return useSelector(() => uiStore$.ui.packFailed.get())
}

export function useIsDarkBg(): boolean {
  return useSelector(() => uiStore$.ui.isDarkBg.get())
}

export function useShowBaselines(): boolean {
  return useSelector(() => uiStore$.ui.showBaselines.get())
}

export function useUiTransform(): {
  scale: number
  offsetX: number
  offsetY: number
} {
  return useSelectorShallow(() => ({
    scale: uiStore$.ui.scale.get(),
    offsetX: uiStore$.ui.offsetX.get(),
    offsetY: uiStore$.ui.offsetY.get(),
  }))
}

export function usePreviewTransform(): {
  scale: number
  offsetX: number
  offsetY: number
} {
  return useSelectorShallow(() => ({
    scale: uiStore$.ui.previewScale.get(),
    offsetX: uiStore$.ui.previewOffsetX.get(),
    offsetY: uiStore$.ui.previewOffsetY.get(),
  }))
}

// Gradient Preset Hooks

export function useGradientPresets(): GradientPreset[] {
  return useSelector(() => gradientPresetStore$.presets.get())
}

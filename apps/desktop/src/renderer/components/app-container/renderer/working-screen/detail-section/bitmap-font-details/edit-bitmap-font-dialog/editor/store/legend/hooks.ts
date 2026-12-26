import { useSelector } from '@legendapp/state/react'
import type { GradientPreset } from 'src/types/gradient-preset'

import type { GlyphGroup } from './glyph-groups'
import { glyphStore$ } from './glyph-store'
import { projectStore$ } from './project-store'
import { gradientPresetStore$ } from './stores/gradient-preset-store'
import { type LayoutData, layoutStore$ } from './stores/layout-store'
import {
  type FontResource,
  type MetricData,
  styleStore$,
  type StyleStoreState,
} from './stores/style-store'
import type { FontGlyphData, ImageGlyphData } from './types'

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
  return useSelector(() => ({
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

export function usePreviewText(): string {
  return useSelector(() => projectStore$.previewText.get())
}

export function usePackFailed(): boolean {
  return useSelector(() => glyphStore$.packing.packFailed.get())
}

// Gradient Preset Hooks

export function useGradientPresets(): GradientPreset[] {
  return useSelector(() => gradientPresetStore$.presets.get())
}

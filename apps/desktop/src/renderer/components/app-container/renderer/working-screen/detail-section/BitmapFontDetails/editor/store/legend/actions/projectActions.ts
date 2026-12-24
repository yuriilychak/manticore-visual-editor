import type { ExportGlyphData, ExportProjectData } from '@snowb/export-core'

import { MAX_ATLAS_SIZE } from '../atlasLimits'
import { DEBUG_CONFIG } from '../config'
import { CHARSET_PRESETS, createGlyphGroup } from '../glyphGroups'
import { getGlyphList, glyphStore$ } from '../glyphStore'
import {
  projectStore$,
  setCurrentProject,
  setGlyphGroups,
  setInitializing,
} from '../projectStore'
import { resetEffectDraft } from '../stores/effectDraftStore'
import { resetFontDraft } from '../stores/fontDraftStore'
import { layoutStore$ } from '../stores/layoutStore'
import {
  getMainFamily,
  getOpentype,
  styleStore$,
} from '../stores/styleStore'
import { uiStore$ } from '../stores/uiStore'
import {
  addProject,
} from '../stores/workspaceStore'

import {
  ensureSpaceGlyph,
  initializeGlyphsFromText,
} from './glyphActions'
import {
  cancelAllOperations,
  isApplyingPackingBatch,
  packStyle,
} from './packingActions'

export interface ProjectInitData {
  id?: number
  name?: string
  text?: string
  deferPack?: boolean
}

let cleanupFunctions: Array<() => void> = []

export async function initializeProject(
  projectData: ProjectInitData = {},
): Promise<void> {
  if (DEBUG_CONFIG.logBatchUpdates) console.log('[Project] Initializing...')

  setInitializing(true)

  try {
    // Cancel any pending operations
    cancelAllOperations()

    // Set project info
    const id = projectData.id || Date.now()
    const name = projectData.name || 'Unnamed'
    const text = projectData.text ?? CHARSET_PRESETS.Latin

    setCurrentProject({ id, name, text })
    setGlyphGroups([createGlyphGroup('Latin', text)])
    addProject({ id, name })

    // Initialize glyphs
    initializeGlyphsFromText(text)
    ensureSpaceGlyph()

    if (projectData.deferPack) return

    // Use requestIdleCallback for non-blocking initialization
    // Note: setupAutoRunListeners() is deferred until after the initial pack
    // completes to prevent auto-run triggers during initialization from causing
    // redundant packing operations.
    const currentProjectId = id
    const finalizePack = async () => {
      // Guard: skip if project has switched before callback fires
      if (projectStore$.current.id.get() !== currentProjectId) return
      await packStyle()
      // Re-check after async operation
      if (projectStore$.current.id.get() !== currentProjectId) return
      // Setup auto-run listeners after initial pack to avoid race conditions
      setupAutoRunListeners()
      setInitializing(false)
      if (DEBUG_CONFIG.logBatchUpdates)
        console.log('[Project] Initialization complete')
    }

    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(() => finalizePack(), { timeout: 100 })
    } else {
      setTimeout(() => finalizePack(), 16)
    }
  } catch (error) {
    console.error('[Project] Initialization failed:', error)
    setInitializing(false)
    throw error
  }
}

let styleDebounceTimer: number | null = null

export function setupAutoRunListeners(): void {
  cleanupListeners()
  resetEffectDraft()
  resetFontDraft()

  // Font changes - requires glyph regeneration
  const unsubscribeFontSize = styleStore$.style.font.size.onChange(() => {
    debouncedStyleChange()
  })

  const unsubscribeFontFonts = styleStore$.style.font.fonts.onChange(() => {
    debouncedStyleChange()
  })

  const unsubscribeFontSharp = styleStore$.style.font.sharp.onChange(() => {
    debouncedStyleChange()
  })

  // Variable font variation settings changes - requires glyph regeneration
  const unsubscribeVariationSettings =
    styleStore$.style.font.variationSettings.onChange(() => {
      debouncedStyleChange()
    })

  // Fill changes - requires glyph regeneration
  const unsubscribeFill = styleStore$.style.fill.onChange(() => {
    debouncedStyleChange()
  })

  // Stroke changes - requires glyph regeneration
  const unsubscribeStroke = styleStore$.style.stroke.onChange(() => {
    debouncedStyleChange()
  })

  const unsubscribeUseStroke = styleStore$.style.useStroke.onChange(() => {
    debouncedStyleChange()
  })

  // Shadow changes - requires glyph regeneration
  const unsubscribeShadow = styleStore$.style.shadow.onChange(() => {
    debouncedStyleChange()
  })

  const unsubscribeUseShadow = styleStore$.style.useShadow.onChange(() => {
    debouncedStyleChange()
  })

  // Inner shadow changes - requires glyph regeneration
  const unsubscribeInnerShadow = styleStore$.style.innerShadow.onChange(() => {
    debouncedStyleChange()
  })

  const unsubscribeUseInnerShadow = styleStore$.style.useInnerShadow.onChange(
    () => {
      debouncedStyleChange()
    },
  )

  cleanupFunctions = [
    unsubscribeFontSize,
    unsubscribeFontFonts,
    unsubscribeFontSharp,
    unsubscribeVariationSettings,
    unsubscribeFill,
    unsubscribeStroke,
    unsubscribeUseStroke,
    unsubscribeShadow,
    unsubscribeUseShadow,
    unsubscribeInnerShadow,
    unsubscribeUseInnerShadow,
  ]

  if (DEBUG_CONFIG.logBatchUpdates)
    console.log('[Project] Auto-run listeners setup complete')
}

function debouncedStyleChange(): void {
  if (isApplyingPackingBatch()) {
    void packStyle()
    return
  }
  if (styleDebounceTimer) {
    window.clearTimeout(styleDebounceTimer)
  }
  styleDebounceTimer = window.setTimeout(() => {
    packStyle()
    styleDebounceTimer = null
  }, 50)
}

export function cleanupListeners(): void {
  cleanupFunctions.forEach((cleanup) => cleanup())
  cleanupFunctions = []

  // Cancel pending debounce timers to prevent stale callbacks
  if (styleDebounceTimer) {
    window.clearTimeout(styleDebounceTimer)
    styleDebounceTimer = null
  }
}

// ============================================================================
// Project Management
// ============================================================================

export { setText } from './glyphActions'

/**
 * Collect all necessary data from Legend State stores
 * in a format compatible with export functions.
 */
export function getExportProjectData(): ExportProjectData {
  if (layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE) {
    throw new Error(`Atlas exceeds ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px. Split the font before exporting.`)
  }
  const style = styleStore$.style.get()
  const layout = layoutStore$.layout.get()
  const globalAdjustMetric = styleStore$.globalAdjustMetric.get()
  const text = projectStore$.current.text.get()
  const name = projectStore$.current.name.get()
  const ui = uiStore$.ui.get()

  const glyphListRaw = getGlyphList(text)
  const groups = projectStore$.glyphGroups.get()
  const spaceIsAssigned = groups.some((group) => group.text.includes(' '))
  const outputLineHeight = styleStore$.outputFont.lineHeight.get()
  const glyphList: ExportGlyphData[] = glyphListRaw.map((glyph) => ({
    type: glyph.type,
    letter: glyph.letter,
    groupYOffset: (() => {
      const group = groups.find((item) => item.text.includes(glyph.letter)) ?? groups[0]
      return group ? (outputLineHeight - group.size * group.lineHeight) / 2 : 0
    })(),
    x: glyph.x,
    y: glyph.y,
    page: glyph.page,
    width: glyph.width,
    height: glyph.height,
    fontWidth: glyph.fontWidth,
    trimOffsetTop: glyph.trimOffsetTop,
    trimOffsetLeft: glyph.trimOffsetLeft,
    adjustMetric: {
      xAdvance: glyph.adjustMetric.xAdvance,
      xOffset: glyph.adjustMetric.xOffset,
      yOffset: glyph.adjustMetric.yOffset,
    },
    kerning: glyph.kerning,
  }))

  return {
    name,
    style: {
      font: {
        ...style.font,
        mainFamily: getMainFamily(),
        opentype: getOpentype(),
      },
    },
    layout,
    globalAdjustMetric,
    glyphList,
    outputFont: {
      size: styleStore$.outputFont.size.get(),
      lineHeight: styleStore$.outputFont.lineHeight.get(),
      sizeRange: styleStore$.outputFont.sizeRange.get(),
    },
    glyphFonts: groups.map((group, index) => ({
      text: `${index === 0 && !spaceIsAssigned ? ' ' : ''}${group.text}`,
      size: group.size,
      opentype: style.font.fonts.find((font) => font.sourceIndex === group.fontSourceIndex)?.opentype
        ?? style.font.fonts[0]?.opentype ?? null,
    })),
    ui: {
      width: ui.width,
      height: ui.height,
    },
    packCanvases: null,
    sourceRevision: glyphStore$.glyphDataVersion.get(),
  }
}

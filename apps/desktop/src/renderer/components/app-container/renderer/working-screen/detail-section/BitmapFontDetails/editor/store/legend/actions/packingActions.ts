import { batch, opaqueObject } from '@legendapp/state'
import type { AdaptedFont } from '@snowb/font-core'
import type { GlyphRenderConfig } from '@snowb/font-engine'
import { engine } from 'src/engine'

import type { GlyphGroup } from '../glyphGroups'
import {
  batchUpdateGlyphInfo,
  glyphStore$,
  incrementGlyphDataVersion,
  setPackingState,
  setRenderingState,
} from '../glyphStore'
import {
  clearPackTimer,
  getPackLastExecuteTime,
  getPackTimer,
  getProjectText,
  projectStore$,
  setPackLastExecuteTime,
  setPackTimer,
} from '../projectStore'
import { getPatternImage } from '../stores/styleSetterFactory'
import {
  type FillData,
  type FontData,
  type FontResource,
  type ShadowData,
  type StrokeData,
  styleStore$,
} from '../stores/styleStore'
import { setPackFailed } from '../stores/uiStore'
import type { GlyphInfoUpdate } from '../types'

let glyphRenderingAbortController: AbortController | null = null
const pendingRenderGroups = new Set<string>()
let fullRenderRequired = true
let pendingGroupChanges: Set<string> | null = null
let packIsScheduled = false
let regeneratingAtlasNames: Set<string> | null = null
let applyingBatch = false
let deferredFullRender = false
const deferredGroups = new Set<string>()
let deferredPack = false
const deferredImageIndices = new Set<number>()
const imageRenderTasks = new Map<string, ReturnType<ReturnType<typeof engine>['imagePreview']>>()
const appliedImages = new WeakMap<object, ReturnType<ReturnType<typeof engine>['imagePreview']>>()

export function isApplyingPackingBatch(): boolean { return applyingBatch }

export function applyPackingBatch(apply: () => void): void {
  applyingBatch = true
  try {
    apply()
  } finally {
    applyingBatch = false
    if (deferredFullRender || deferredGroups.size > 1 || (deferredGroups.size > 0 && deferredImageIndices.size > 0)) void packStyle()
    else if (deferredGroups.size === 1) void packStyle(deferredGroups.values().next().value)
    else if (deferredImageIndices.size) {
      const indices = new Set(deferredImageIndices)
      void refreshImageGlyphEffects(indices).then(() => {
        if ([...indices].some((index) => glyphStore$.imageGlyphs[index]?.selected.get())) throttlePack()
      }).catch((error: unknown) => {
        console.error('[Packing] Failed to render image glyphs:', error)
      })
    } else if (deferredPack) throttlePack()
    deferredFullRender = false
    deferredGroups.clear()
    deferredPack = false
    deferredImageIndices.clear()
  }
}

function atlasNamesForGroups(names: ReadonlySet<string>, groups: GlyphGroup[]): Set<string> {
  return new Set(Array.from(names, (name) => {
    const group = groups.find((candidate) => candidate.name === name)
    return group?.useOwnAtlas && group.name !== 'Latin' ? group.name : 'Latin'
  }))
}

export function isAtlasRegenerating(name: string): boolean {
  return regeneratingAtlasNames === null || regeneratingAtlasNames.has(name)
}

/** Request one shared atlas build after the base glyph measurements are ready. */
export function pack(changedGroups: ReadonlySet<string> | null = null): void {
  regeneratingAtlasNames = changedGroups ? atlasNamesForGroups(changedGroups, projectStore$.glyphGroups.get()) : null
  batch(() => {
    setPackFailed(false)
    glyphStore$.packing.previewRevision.set(value => value + 1)
  })
}

// ============================================================================
// Pack Style (Regenerate Glyphs)
interface StyleConfig {
  font: FontData & {
    mainFont: FontResource | null
    mainFamily: string
    opentype: AdaptedFont | null
    family: string
    minBaseLine: number
    maxBaseLine: number
  }
  fill: FillData
  stroke: StrokeData | undefined
  shadow: ShadowData | undefined
  innerShadow: ShadowData | undefined
}

export function createStyleConfig(group?: GlyphGroup, scale = 1, style = styleStore$.style.get()): StyleConfig {
  const selected = group?.fontSourceIndex == null
    ? null
    : style.font.fonts.find((font) => font.sourceIndex === group.fontSourceIndex)
  const mainFont = selected ?? style.font.fonts[0] ?? null
  const fonts = mainFont
    ? [mainFont, ...style.font.fonts.filter((font) => font !== mainFont)]
    : style.font.fonts

  const fontConfig = {
    ...style.font,
    fonts,
    size: Math.max(1, Math.round((group?.size ?? style.font.size) * scale)),
    lineHeight: group?.lineHeight ?? style.font.lineHeight,
    sharp: group?.sharp ?? style.font.sharp,
    mainFont,
    mainFamily: mainFont ? mainFont.family : 'sans-serif',
    opentype: mainFont ? mainFont.opentype : null,
    family: fonts.map((font) => `"${font.family}"`).join(',') || 'sans-serif',
    minBaseLine: Math.min(
      style.font.middle,
      style.font.hanging,
      style.font.top,
      style.font.alphabetic,
      style.font.ideographic,
      style.font.bottom,
    ),
    maxBaseLine: Math.max(
      style.font.middle,
      style.font.hanging,
      style.font.top,
      style.font.alphabetic,
      style.font.ideographic,
      style.font.bottom,
    ),
  }

  return {
    font: fontConfig,
    fill: style.fill,
    stroke: style.useStroke ? style.stroke : undefined,
    shadow: style.useShadow ? style.shadow : undefined,
    innerShadow: style.useInnerShadow ? style.innerShadow : undefined,
  }
}

/** Attach the decoded patterns for the engine's glyph effects. */
export function toGlyphRenderConfig(config: StyleConfig): GlyphRenderConfig {
  return {
    font: {
      ...config.font,
      fonts: config.font.fonts,
    },
    fill: {
      ...config.fill,
      patternImage: getPatternImage('fill'),
    },
    stroke: config.stroke
      ? {
          ...config.stroke,
          patternImage: getPatternImage('stroke'),
        }
      : undefined,
    shadow: config.shadow,
    innerShadow: config.innerShadow,
  }
}

export async function renderGlyphGroups(scale = 1, signal?: AbortSignal, changedGroups?: ReadonlySet<string>): Promise<{
  glyphs: Map<string, GlyphInfoUpdate>
}> {
  return engine().measure(
    projectStore$.glyphGroups.get(),
    getProjectText(),
    group => createStyleConfig(group, scale).font,
    scale,
    signal,
    changedGroups,
  )
}

export async function packStyle(changedGroupName?: string): Promise<void> {
  if (applyingBatch) {
    if (changedGroupName) deferredGroups.add(changedGroupName)
    else deferredFullRender = true
    return
  }
  if (changedGroupName) pendingRenderGroups.add(changedGroupName)
  else {
    pendingRenderGroups.clear()
    fullRenderRequired = true
  }
  const changedGroups = fullRenderRequired ? undefined : new Set(pendingRenderGroups)
  regeneratingAtlasNames = changedGroups
    ? atlasNamesForGroups(changedGroups, projectStore$.glyphGroups.get())
    : null
  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
  }

  glyphRenderingAbortController = new AbortController()
  const signal = glyphRenderingAbortController.signal

  setRenderingState(true)

  try {
    if (!changedGroups) {
      await refreshImageGlyphEffects(undefined, signal)
      if (signal.aborted) return
    }
    const { glyphs } = await renderGlyphGroups(1, signal, changedGroups)
    if (signal.aborted) return
    batchUpdateGlyphInfo(Array.from(glyphs.values()))
    pendingRenderGroups.clear()
    fullRenderRequired = false
    throttlePack(changedGroups)
  } catch (error) {
    if (!signal.aborted) {
      glyphStore$.packing.previewRevision.set(0)
      setPackFailed(true)
      console.error('[Packing] Failed to render glyphs:', error)
    }
  } finally {
    if (glyphRenderingAbortController?.signal === signal) setRenderingState(false)
  }
}

async function refreshImageGlyphEffects(indices?: ReadonlySet<number>, signal?: AbortSignal): Promise<void> {
  const images = glyphStore$.imageGlyphs.get()
  const style = styleStore$.style.get()
  const updates = await Promise.all(images.flatMap((glyph, index) => {
    if (!glyph.rawSource || (indices && !indices.has(index))) return []
    const task = engine().imagePreview(glyph.rawSource, glyph.effectFlags, style, glyph.scale)
    imageRenderTasks.set(glyph.uid, task)
    // A cancelled caller may have requested this task without publishing its result.
    if (glyph.source && appliedImages.get(glyph.source) === task) return []
    return [task.then(async ({ canvas, padding }) => ({
      index, glyph, task, canvas, padding, blob: await canvas.convertToBlob(),
    }))]
  }))
  if (!updates.length || signal?.aborted) return
  const bounds = await engine().measureBaseImages(new Map(updates.map(({ index, glyph, canvas, padding }) => [
    index,
    {
      width: canvas.width,
      height: canvas.height,
      trimOffsetLeft: glyph.naturalTrimOffsetLeft,
      trimOffsetTop: glyph.naturalTrimOffsetTop,
      source: { scale: glyph.scale, padding },
    },
  ])))
  if (signal?.aborted) return
  batch(() => {
    updates.forEach(({ index, glyph, task, canvas, blob }) => {
      if (imageRenderTasks.get(glyph.uid) !== task || glyphStore$.imageGlyphs[index].uid.get() !== glyph.uid) {
        return
      }
      if (glyphStore$.imageGlyphs[index].source.get() === canvas && appliedImages.get(canvas) === task) return
      appliedImages.set(canvas, task)
      const previousSrc = glyphStore$.imageGlyphs[index].src.get()
      const { width, height, trimOffsetLeft, trimOffsetTop } = bounds.get(index)!
      glyphStore$.imageGlyphs[index].set({
        ...glyphStore$.imageGlyphs[index].get(),
        source: opaqueObject(canvas),
        src: URL.createObjectURL(blob),
        width, height, trimOffsetLeft, trimOffsetTop,
      })
      if (previousSrc?.startsWith('blob:')) URL.revokeObjectURL(previousSrc)
    })
    if (updates.length) incrementGlyphDataVersion()
  })
}

export async function refreshImageGlyph(index: number): Promise<void> {
  if (applyingBatch) {
    deferredImageIndices.add(index)
    return
  }
  await refreshImageGlyphEffects(new Set([index]))
  if (glyphStore$.imageGlyphs[index]?.selected.get()) throttlePack()
}

const THROTTLE_INTERVAL = 300
const DEBOUNCE_DELAY = 200

export function throttlePack(changedGroups?: ReadonlySet<string>): void {
  if (applyingBatch) {
    deferredPack = true
    if (changedGroups) changedGroups.forEach((name) => deferredGroups.add(name))
    return
  }
  if (!packIsScheduled) pendingGroupChanges = changedGroups ? new Set(changedGroups) : null
  else if (!changedGroups) pendingGroupChanges = null
  else changedGroups.forEach((name) => pendingGroupChanges?.add(name))
  packIsScheduled = true
  const currentTimer = getPackTimer()
  if (currentTimer) {
    window.clearTimeout(currentTimer)
  }

  const elapsed = Date.now() - getPackLastExecuteTime()

  if (elapsed >= THROTTLE_INTERVAL) {
    // Enough time since last execution, fire immediately (via setTimeout(0) for batch propagation)
    const timer = window.setTimeout(() => {
      setPackLastExecuteTime(Date.now())
      const changedGroups = pendingGroupChanges
      pendingGroupChanges = null
      packIsScheduled = false
      pack(changedGroups)
    }, 0)
    setPackTimer(timer)
  } else {
    // Trailing debounce ensures the last change in a burst also triggers pack
    const timer = window.setTimeout(() => {
      setPackLastExecuteTime(Date.now())
      const changedGroups = pendingGroupChanges
      pendingGroupChanges = null
      packIsScheduled = false
      pack(changedGroups)
    }, DEBOUNCE_DELAY)
    setPackTimer(timer)
  }
  // Key fix: do NOT reset lastExecuteTime here - only update when pack() actually runs
}

export function cancelAllOperations(): void {
  glyphStore$.packing.previewRevision.set(0)
  clearPackTimer()
  pendingGroupChanges = null
  packIsScheduled = false
  imageRenderTasks.clear()
  pendingRenderGroups.clear()
  fullRenderRequired = true

  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
    glyphRenderingAbortController = null
  }

  setPackingState(false)
  setRenderingState(false)
}

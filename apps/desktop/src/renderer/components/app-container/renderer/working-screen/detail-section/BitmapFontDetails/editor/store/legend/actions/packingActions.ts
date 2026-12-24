import { batch, opaqueObject } from '@legendapp/state'
import type { AdaptedFont } from '@snowb/font-core'
import {
  getFontGlyphs,
  getFontGlyphsProgressive,
  type GlyphRenderConfig,
} from '@snowb/font-renderer'

import { PERFORMANCE_THRESHOLDS } from '../config'
import type { GlyphGroup } from '../glyphGroups'
import {
  batchUpdateGlyphInfo,
  glyphStore$,
  incrementGlyphDataVersion,
  setPackingState,
  setRenderingState,
  setSourceCanvas,
} from '../glyphStore'
import { getImageGlyphPreview } from '../imageGlyphCache'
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
  getFontFamily,
  getMainFont,
  type ShadowData,
  type StrokeData,
  styleStore$,
} from '../stores/styleStore'
import { setPackFailed } from '../stores/uiStore'
import type { GlyphInfoUpdate } from '../types'

let glyphRenderingAbortController: AbortController | null = null
type GroupRender = ReturnType<typeof getFontGlyphs>
let baseGroupRenders = new Map<string, { letters: string; render: GroupRender }>()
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
const imageRenderTasks = new Map<string, Promise<{ canvas: OffscreenCanvas; padding: number }>>()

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

export function clearPackingCache(): void {
  pendingRenderGroups.clear()
  fullRenderRequired = true
  pendingGroupChanges = null
  packIsScheduled = false
  regeneratingAtlasNames = null
  for (const { render } of baseGroupRenders.values()) {
    render.canvas.width = 0
    render.canvas.height = 0
  }
  baseGroupRenders.clear()
  imageRenderTasks.clear()
  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
    glyphRenderingAbortController = null
  }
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

export function createStyleConfig(group?: GlyphGroup, scale = 1): StyleConfig {
  const style = styleStore$.style.get()
  const selected = group?.fontSourceIndex == null
    ? null
    : style.font.fonts.find((font) => font.sourceIndex === group.fontSourceIndex)
  const mainFont = selected ?? getMainFont()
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
    family: fonts.map((font) => `"${font.family}"`).join(',') || getFontFamily(),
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
    stroke: style.useStroke ? {
      ...style.stroke,
      width: style.stroke.width * (style.stroke.scaleWithFont ? scale : 1),
    } : undefined,
    shadow: style.useShadow ? {
      ...style.shadow,
      blur: style.shadow.blur * (style.shadow.scaleWithFont ? scale : 1),
      offsetX: style.shadow.offsetX * (style.shadow.scaleWithFont ? scale : 1),
      offsetY: style.shadow.offsetY * (style.shadow.scaleWithFont ? scale : 1),
    } : undefined,
    innerShadow: style.useInnerShadow ? {
      ...style.innerShadow,
      blur: style.innerShadow.blur * (style.innerShadow.scaleWithFont ? scale : 1),
      offsetX: style.innerShadow.offsetX * (style.innerShadow.scaleWithFont ? scale : 1),
      offsetY: style.innerShadow.offsetY * (style.innerShadow.scaleWithFont ? scale : 1),
    } : undefined,
  }
}

/**
 * Convert internal StyleConfig to the GlyphRenderConfig expected by
 * getFontGlyphs / getFontGlyphsProgressive, avoiding double type assertions.
 */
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

function toGlyphInfoUpdates(
  glyphs: Map<
    string,
    {
      letter: string
      width: number
      height: number
      fontWidth: number
      fontHeight: number
      trimOffsetTop: number
      trimOffsetLeft: number
      canvasX: number
      canvasY: number
    }
  >,
): GlyphInfoUpdate[] {
  return Array.from(glyphs.values()).map((glyph) => ({
    letter: glyph.letter,
    width: glyph.width,
    height: glyph.height,
    fontWidth: glyph.fontWidth,
    fontHeight: glyph.fontHeight,
    trimOffsetTop: glyph.trimOffsetTop,
    trimOffsetLeft: glyph.trimOffsetLeft,
    canvasX: glyph.canvasX,
    canvasY: glyph.canvasY,
  }))
}

export async function renderGlyphGroups(scale = 1, signal?: AbortSignal, changedGroups?: ReadonlySet<string>): Promise<{
  canvas: OffscreenCanvas
  glyphs: Map<string, ReturnType<typeof toGlyphInfoUpdates>[number]>
}> {
  const groups = projectStore$.glyphGroups.get()
  const spaceIsAssigned = groups.some((group) => group.text.includes(' '))
  const plans = groups.length > 0
    ? groups.map((group, index) => ({ group, letters: Array.from(new Set(`${index === 0 && !spaceIsAssigned ? ' ' : ''}${group.text}`)) }))
    : [{ group: undefined, letters: Array.from(new Set(` ${getProjectText()}`)) }]
  const results: ReturnType<typeof getFontGlyphs>[] = []
  const nextGroupRenders = new Map<string, { letters: string; render: GroupRender }>()

  for (const { group, letters } of plans) {
    if (letters.length === 0) continue
    const key = group?.name ?? ''
    const letterKey = letters.join('')
    const cached = scale === 1 && changedGroups && !changedGroups.has(key)
      ? baseGroupRenders.get(key)
      : undefined
    let result = cached?.letters === letterKey ? cached.render : undefined
    if (!result) {
      const styleOptions = toGlyphRenderConfig(createStyleConfig(group, scale))
      result = letters.length > PERFORMANCE_THRESHOLDS.PROGRESSIVE_THRESHOLD
        ? await getFontGlyphsProgressive(letters, styleOptions, {
            batchSize: PERFORMANCE_THRESHOLDS.BATCH_SIZE,
            signal,
          })
        : getFontGlyphs(letters, styleOptions)
    }
    if (signal?.aborted) throw new DOMException('Rendering cancelled', 'AbortError')
    results.push(result)
    if (scale === 1) nextGroupRenders.set(key, { letters: letterKey, render: result })
  }

  const canvas = new OffscreenCanvas(
    Math.max(1, ...results.map((result) => result.canvas.width)),
    Math.max(1, results.reduce((height, result) => height + result.canvas.height, 0)),
  )
  const ctx = canvas.getContext('2d')
  const glyphs = new Map<string, ReturnType<typeof toGlyphInfoUpdates>[number]>()
  let offsetY = 0
  for (const result of results) {
    ctx?.drawImage(result.canvas, 0, offsetY)
    for (const [letter, glyph] of result.glyphs) {
      glyphs.set(letter, { ...glyph, canvasY: glyph.canvasY + offsetY })
    }
    offsetY += result.canvas.height
  }
  if (scale === 1 && !signal?.aborted) {
    for (const [key, previous] of baseGroupRenders) {
      if (nextGroupRenders.get(key)?.render !== previous.render) {
        previous.render.canvas.width = 0
        previous.render.canvas.height = 0
      }
    }
    baseGroupRenders = nextGroupRenders
  }
  return { canvas, glyphs }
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
    const { canvas, glyphs } = await renderGlyphGroups(1, signal, changedGroups)
    if (signal.aborted) return
    batchUpdateGlyphInfo(toGlyphInfoUpdates(glyphs))
    setSourceCanvas(canvas)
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
    const task = getImageGlyphPreview(glyph.rawSource, glyph.effectFlags, style, glyph.scale)
    if (imageRenderTasks.get(glyph.uid) === task && glyph.source) return []
    imageRenderTasks.set(glyph.uid, task)
    return [task.then(async ({ canvas, padding }) => ({ index, glyph, task, canvas, padding,
      url: URL.createObjectURL(await canvas.convertToBlob()) }))]
  }))
  if (signal?.aborted) {
    updates.forEach(({ url }) => URL.revokeObjectURL(url))
    return
  }
  batch(() => {
    updates.forEach(({ index, glyph, task, canvas, padding, url }) => {
      if (imageRenderTasks.get(glyph.uid) !== task || glyphStore$.imageGlyphs[index].uid.get() !== glyph.uid) {
        URL.revokeObjectURL(url)
        return
      }
      const previousSrc = glyphStore$.imageGlyphs[index].src.get()
      glyphStore$.imageGlyphs[index].set({ ...glyphStore$.imageGlyphs[index].get(), source: opaqueObject(canvas),
        src: url, width: canvas.width, height: canvas.height,
        trimOffsetLeft: Math.round(glyph.naturalTrimOffsetLeft * glyph.scale) + padding,
        trimOffsetTop: Math.round(glyph.naturalTrimOffsetTop * glyph.scale) + padding })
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

  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
    glyphRenderingAbortController = null
  }

  setPackingState(false)
  setRenderingState(false)
}

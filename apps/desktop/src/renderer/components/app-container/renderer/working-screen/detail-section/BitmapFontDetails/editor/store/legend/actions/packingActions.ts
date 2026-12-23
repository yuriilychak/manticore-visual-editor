import { batch, opaqueObject } from '@legendapp/state'
import type { AdaptedFont } from '@snowb/font-core'
import {
  getFontGlyphs,
  getFontGlyphsProgressive,
  type GlyphRenderConfig,
} from '@snowb/font-renderer'
import { isPackingCancelled as isCancelError, PackingEngine, type PreviewPageInput } from 'src/utils/PackingEngine'

import { MAX_ATLAS_SIZE } from '../atlasLimits'
import { DEBUG_CONFIG, PERFORMANCE_THRESHOLDS } from '../config'
import { getAtlasPageByLetter, getOwnAtlasGroups, type GlyphGroup } from '../glyphGroups'
import {
  batchUpdateGlyphInfo,
  batchUpdateGlyphPositions,
  getGlyphForLetter,
  getPackCanvases,
  getRectangleList,
  getSourceCanvas,
  glyphStore$,
  incrementGlyphDataVersion,
  resetFailedGlyphPositions,
  resetGlyphPages,
  setPackCanvases,
  setPackingState,
  setRenderingState,
  setSourceCanvas,
} from '../glyphStore'
import { renderImageGlyphEffectsAsync } from '../imageGlyphWorker'
import {
  clearPackTimer,
  getPackLastExecuteTime,
  getPackTimer,
  getProjectText,
  projectStore$,
  setPackLastExecuteTime,
  setPackTimer,
} from '../projectStore'
import {
  getPackingParams,
  layoutStore$,
  setPackSize,
} from '../stores/layoutStore'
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
import { setPackFailed, setSize } from '../stores/uiStore'
import type { CanvasSource, GlyphInfoUpdate, TextRectangle } from '../types'

let packingEngine: PackingEngine | null = null
let packingAbortController: AbortController | null = null
let glyphRenderingAbortController: AbortController | null = null
type GroupRender = ReturnType<typeof getFontGlyphs>
let baseGroupRenders = new Map<string, { letters: string; render: GroupRender }>()
const pendingRenderGroups = new Set<string>()
let fullRenderRequired = true
type PageResult = { pageIndex: number; list: TextRectangle[]; maxWidth: number; maxHeight: number }
let lastPackedPages: { keys: Array<string | null>; inputs: string[]; results: PageResult[] } | null = null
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

export function initPackingEngine(): void {
  if (!packingEngine) {
    packingEngine = new PackingEngine({
      maxConcurrentWorkers: Math.min(navigator.hardwareConcurrency || 4, 8),
      enableSentry: true,
    })
  }
}

function getPackingEngine(): PackingEngine {
  if (!packingEngine) {
    initPackingEngine()
  }
  return packingEngine!
}

export function destroyPackingEngine(): void {
  pendingRenderGroups.clear()
  fullRenderRequired = true
  lastPackedPages = null
  pendingGroupChanges = null
  packIsScheduled = false
  regeneratingAtlasNames = null
  for (const { render } of baseGroupRenders.values()) {
    render.canvas.width = 0
    render.canvas.height = 0
  }
  baseGroupRenders.clear()
  imageRenderTasks.clear()
  if (packingEngine) {
    packingEngine.cancelPacking()
    packingEngine.destroy()
    packingEngine = null
  }

  if (packingAbortController) {
    packingAbortController.abort()
    packingAbortController = null
  }

  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
    glyphRenderingAbortController = null
  }
}

export function pack(changedGroups: ReadonlySet<string> | null = null): void {
  const engine = getPackingEngine()

  engine.cancelPacking()

  if (packingAbortController) {
    packingAbortController.abort()
  }

  packingAbortController = new AbortController()

  const { padding } = getPackingParams()
  const text = getProjectText()

  const rectangleList = getRectangleList(text, padding)
  const validList = rectangleList.filter(
    ({ width, height }) => !!(width && height),
  )
  validList.sort((a, b) => b.height - a.height)

  const groups = projectStore$.glyphGroups.get()
  const ownGroups = getOwnAtlasGroups(groups)
  const pageByLetter = getAtlasPageByLetter(groups)
  const pageGroups = Array.from({ length: ownGroups.length + 1 }, () => [] as TextRectangle[])
  for (const rectangle of validList) pageGroups[pageByLetter.get(rectangle.letter) ?? 0].push(rectangle)
  const pages = pageGroups.map((rectangles, index) => ({
    rectangles,
    key: index === 0 ? null : ownGroups[index - 1].name,
  })).filter((page) => page.rectangles.length > 0)
  if (pages.length === 0) pages.push({ rectangles: [], key: null })
  const nonemptyPages = pages.map((page) => page.rectangles)
  const pageKeys = pages.map((page) => page.key)
  const pageInputs = nonemptyPages.map((rectangles) => JSON.stringify(rectangles.map(({ letter, type, uid, width, height }) => [letter, type, uid, width, height])))
  const pageCount = pages.length
  const canReuse = changedGroups !== null && lastPackedPages?.keys.length === pageCount &&
    pageKeys.every((key, index) => key === lastPackedPages?.keys[index]) &&
    getPackCanvases().length === pageCount
  regeneratingAtlasNames = canReuse && changedGroups
    ? atlasNamesForGroups(changedGroups, groups)
    : null
  const reusedPages = new Map<number, PageResult>()
  if (canReuse && lastPackedPages) {
    const dirtyKeys = new Set(Array.from(atlasNamesForGroups(changedGroups, groups), (name) => name === 'Latin' ? null : name))
    pageKeys.forEach((key, index) => {
      if (!dirtyKeys.has(key) && pageInputs[index] === lastPackedPages!.inputs[index]) {
        reusedPages.set(index, lastPackedPages!.results[index])
      }
    })
    pageKeys.forEach((key, index) => {
      if (!reusedPages.has(index)) regeneratingAtlasNames?.add(key ?? 'Latin')
    })
  }
  setPackingState(true)
  setPackFailed(false)
  layoutStore$.layout.page.set(pageCount)

  if (DEBUG_CONFIG.logBatchUpdates) {
    console.log(
      `[Packing] Starting with ${validList.length} glyphs across ${pageCount} page(s)`,
    )
  }

  resetGlyphPages()

  executePacking(nonemptyPages, pageKeys, pageInputs, reusedPages)
}

async function executePacking(
  pageGroups: TextRectangle[][],
  pageKeys: Array<string | null>,
  pageInputs: string[],
  reusedPages: Map<number, PageResult>,
): Promise<void> {
  const engine = getPackingEngine()
  const signal = packingAbortController?.signal

  try {
    if (packingAbortController?.signal.aborted) {
      return
    }

    const changedIndices = pageGroups.flatMap((_, index) => reusedPages.has(index) ? [] : [index])
    const results = changedIndices.length > 0
      ? await engine.startPacking(changedIndices.map((index) => pageGroups[index]), undefined,
          changedIndices.map((index) => buildPreviewPageInput(pageGroups[index])))
      : []

    if (signal?.aborted) {
      return
    }

    const packedByIndex = new Map(changedIndices.map((pageIndex, index) => [pageIndex, results[index]]))
    const pageResults = pageGroups.map((_, pageIndex): PageResult => {
      const reused = reusedPages.get(pageIndex)
      if (reused) return reused
      const result = packedByIndex.get(pageIndex)!
      return { pageIndex, list: result.rectangles, maxWidth: result.width, maxHeight: result.height }
    })
    const atlasPages = new Map(changedIndices.flatMap((pageIndex, index) =>
      results[index].pixels && results[index].pixelSide
        ? [[pageIndex, { pixels: results[index].pixels!, side: results[index].pixelSide! }] as const]
        : []))

    const completed = await processPackingResults(pageResults, pageGroups.length, signal, reusedPages, atlasPages)
    if (completed && !signal?.aborted) {
      lastPackedPages = { keys: pageKeys, inputs: pageInputs, results: pageResults }
    } else if (!signal?.aborted) {
      lastPackedPages = null
    }

    if (!signal?.aborted) setPackingState(false)
  } catch (error) {
    if (!isCancelError(error)) {
      console.error('[Packing] Failed:', error)
    }
    // A newer pack() that replaced our controller now owns the packing state
    if (!packingAbortController || packingAbortController.signal === signal) {
      setPackingState(false)
    }
  }
}

function buildPreviewPageInput(rectangles: TextRectangle[]): PreviewPageInput {
  const sourceCanvas = getSourceCanvas()
  const images = new Map(glyphStore$.imageGlyphs.get().map((image) => [image.uid, image]))
  const sources: CanvasSource[] = []
  const sourceIndex = (source: CanvasSource): number => {
    let index = sources.indexOf(source)
    if (index < 0) {
      index = sources.length
      sources.push(source)
    }
    return index
  }
  const draws = rectangles.map((rectangle) => {
    const glyph = rectangle.type === 'image' && rectangle.uid
      ? images.get(rectangle.uid)
      : getGlyphForLetter(rectangle.letter)
    if (!glyph || glyph.width <= 0 || glyph.height <= 0) return null
    if (glyph.type === 'image') {
      const source = glyph.source
      if (!source) return null
      return { source: sourceIndex(source), sx: 0, sy: 0, sw: source.width, sh: source.height,
        dw: glyph.width, dh: glyph.height }
    }
    if (!sourceCanvas) return null
    return { source: sourceIndex(sourceCanvas), sx: glyph.canvasX, sy: glyph.canvasY,
      sw: glyph.width, sh: glyph.height, dw: glyph.width, dh: glyph.height }
  })
  return { sources, draws, padding: layoutStore$.layout.padding.get() }
}

async function processPackingResults(
  pageResults: PageResult[],
  pageCount: number,
  signal?: AbortSignal,
  reusedPages = new Map<number, PageResult>(),
  atlasPages = new Map<number, { pixels: Uint8Array; side: number }>(),
): Promise<boolean> {
    for (const page of pageResults) {
      if (!reusedPages.has(page.pageIndex) && page.list.length > 0 && !atlasPages.has(page.pageIndex)) {
        throw new Error(`Missing preview atlas pixels for page ${page.pageIndex}`)
      }
    }
    const previousCanvases = getPackCanvases()
    assignGlyphPositions(pageResults)
    calculateAndSetDimensions(pageResults)
    if (reusedPages.size > 0 && previousCanvases.some((canvas) =>
      canvas.width !== layoutStore$.layout.packWidth.get() || canvas.height !== layoutStore$.layout.packHeight.get())) {
      regeneratingAtlasNames = null
    }
    if (layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE) {
      setPackCanvases([])
      setPackFailed(true)
      return false
    }
    await generatePageCanvases(pageCount, signal, reusedPages, atlasPages)
    if (signal?.aborted) return false
    handleFailedGlyphs(pageResults)
    updateUIState(pageResults, pageCount)
    return true
}

function assignGlyphPositions(
  pageResults: {
    pageIndex: number
    list: TextRectangle[]
    maxWidth: number
    maxHeight: number
  }[],
): void {
  const updates = pageResults.flatMap(({ pageIndex, list }) =>
    list.map((rectangle) => ({
      letter: rectangle.letter,
      x: rectangle.x ?? 0,
      y: rectangle.y ?? 0,
      page: pageIndex,
      type: rectangle.type,
      uid: rectangle.uid,
    })),
  )

  batchUpdateGlyphPositions(updates)

  const missingGlyphs: string[] = []
  updates.forEach(({ letter }) => {
    const glyph = getGlyphForLetter(letter)
    if (!glyph) {
      missingGlyphs.push(letter)
    }
  })

  if (missingGlyphs.length > 0 && DEBUG_CONFIG.logBatchUpdates) {
    console.warn(
      `[Packing] Could not find glyphs for letters: ${missingGlyphs.join(', ')}`,
    )
  }
}

function calculateAndSetDimensions(
  pageResults: {
    pageIndex: number
    list: TextRectangle[]
    maxWidth: number
    maxHeight: number
  }[],
): void {
  const largestDimension = Math.max(
    1,
    ...pageResults.map(({ maxWidth, maxHeight }) => Math.max(maxWidth, maxHeight)),
  )
  const squareSize = 2 ** Math.ceil(Math.log2(largestDimension))
  setPackSize(squareSize, squareSize)
}

async function generatePageCanvases(pageCount: number, signal?: AbortSignal, reusedPages = new Map<number, PageResult>(), atlasPages = new Map<number, { pixels: Uint8Array; side: number }>()): Promise<void> {
  const layout = layoutStore$.layout.get()
  const previousCanvases = getPackCanvases()

  const canvases = Array.from({ length: pageCount }, (_, pageIndex) => {
    const previous = previousCanvases[pageIndex]
    if (reusedPages.has(pageIndex) && previous?.width === layout.packWidth && previous.height === layout.packHeight) {
      return previous
    }
    const canvas = new OffscreenCanvas(layout.packWidth, layout.packHeight)
    const page = atlasPages.get(pageIndex)
    const context = canvas.getContext('2d')
    if (page) {
      if (!context || page.side > canvas.width || page.side > canvas.height)
        throw new Error(`Invalid preview atlas page ${pageIndex}`)
      const image = context.createImageData(page.side, page.side)
      image.data.set(page.pixels)
      context.putImageData(image, 0, 0)
    } else if (reusedPages.has(pageIndex) && previous) {
      context?.drawImage(previous, 0, 0)
    }
    return canvas
  })

  if (signal?.aborted) return

  setPackCanvases(canvases)

  if (DEBUG_CONFIG.logBatchUpdates) {
    console.log(`[Packing] Generated ${canvases.length} page canvases`)
  }
}

function handleFailedGlyphs(
  pageResults: {
    pageIndex: number
    list: TextRectangle[]
    maxWidth: number
    maxHeight: number
  }[],
): void {
  const packedLetters = new Set(
    pageResults.flatMap(({ list }) => list.map((rect) => rect.letter)),
  )
  resetFailedGlyphPositions(packedLetters)
}

function updateUIState(
  pageResults: {
    pageIndex: number
    list: TextRectangle[]
    maxWidth: number
    maxHeight: number
  }[],
  pageCount: number,
): void {
  const layout = layoutStore$.layout.get()

  const cols = Math.ceil(Math.sqrt(pageCount))
  const rows = Math.ceil(pageCount / cols)
  const spacing = 20
  const gridWidth = cols * layout.packWidth + (cols - 1) * spacing
  const gridHeight = rows * layout.packHeight + (rows - 1) * spacing

  setSize(gridWidth, gridHeight)

  const failedPages = pageResults.filter(({ list }) => list.length === 0)
  const hasFailed = failedPages.length > 0

  if (hasFailed && DEBUG_CONFIG.logBatchUpdates) {
    console.warn(
      `[Packing] Failed for ${failedPages.length} page(s): ${failedPages.map((p) => p.pageIndex).join(', ')}`,
    )
  }

  setPackFailed(hasFailed)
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
  getPackingEngine().cancelPacking()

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
    if (!isCancelError(error)) {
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
    const task = renderImageGlyphEffectsAsync(glyph.rawSource, glyph.effectFlags, style, glyph.scale)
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
  clearPackTimer()
  pendingGroupChanges = null
  packIsScheduled = false

  if (packingAbortController) {
    packingAbortController.abort()
    packingAbortController = null
  }

  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
    glyphRenderingAbortController = null
  }

  if (packingEngine) {
    packingEngine.cancelPacking()
  }

  setPackingState(false)
  setRenderingState(false)
}

import { batch, opaqueObject } from '@legendapp/state'
import { isPackingCancelled as isCancelError } from '@snowb/atlas-core'
import type { AdaptedFont } from '@snowb/font-core'
import {
  getFontGlyphs,
  getFontGlyphsProgressive,
  type GlyphRenderConfig,
} from '@snowb/font-renderer'
import { composeCanvas, type DrawCommand } from 'src/utils/canvasComposition'
import { PackingEngine } from 'src/utils/PackingEngine'

import { MAX_ATLAS_SIZE } from '../atlasLimits'
import { DEBUG_CONFIG, PERFORMANCE_THRESHOLDS } from '../config'
import { getAtlasPageByLetter, getOwnAtlasGroups, type GlyphGroup } from '../glyphGroups'
import {
  batchUpdateGlyphInfo,
  batchUpdateGlyphPositions,
  getGlyphForLetter,
  getGlyphList,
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
import type { GlyphInfoUpdate, ImageGlyphData, TextRectangle } from '../types'

let packingEngine: PackingEngine | null = null
let packingAbortController: AbortController | null = null
let glyphRenderingAbortController: AbortController | null = null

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

export function pack(): void {
  const engine = getPackingEngine()

  engine.cancelPacking()

  if (packingAbortController) {
    packingAbortController.abort()
  }

  packingAbortController = new AbortController()
  setPackingState(true)
  setPackFailed(false)

  const {
    auto,
    width,
    height,
    spacing,
    padding,
    fixedSize,
  } = getPackingParams()
  const text = getProjectText()

  const rectangleList = getRectangleList(text, padding, spacing)
  const validList = rectangleList.filter(
    ({ width, height }) => !!(width && height),
  )
  validList.sort((a, b) => b.height - a.height)

  const groups = projectStore$.glyphGroups.get()
  const ownGroups = getOwnAtlasGroups(groups)
  const pageByLetter = getAtlasPageByLetter(groups)
  const pageGroups = Array.from({ length: ownGroups.length + 1 }, () => [] as TextRectangle[])
  for (const rectangle of validList) pageGroups[pageByLetter.get(rectangle.letter) ?? 0].push(rectangle)
  const nonemptyPages = pageGroups.filter((group) => group.length > 0)
  if (nonemptyPages.length === 0) nonemptyPages.push([])
  const pageCount = nonemptyPages.length
  layoutStore$.layout.page.set(pageCount)

  if (DEBUG_CONFIG.logBatchUpdates) {
    console.log(
      `[Packing] Starting with ${validList.length} glyphs across ${pageCount} page(s)`,
    )
  }

  resetGlyphPages()

  executePacking(nonemptyPages, {
    auto,
    width,
    height,
    spacing,
    padding,
    page: pageCount,
    fixedSize,
  })
}

async function executePacking(
  pageGroups: TextRectangle[][],
  options: {
    auto: boolean
    width: number
    height: number
    spacing: number
    padding: number
    page: number
    fixedSize: boolean
  },
): Promise<void> {
  const engine = getPackingEngine()
  const signal = packingAbortController?.signal

  try {
    if (packingAbortController?.signal.aborted) {
      return
    }

    const results = await engine.startPacking(
      pageGroups,
      {
        auto: options.auto,
        width: options.width,
        height: options.height,
        spacing: options.spacing,
        padding: options.padding,
        page: options.page,
        fixedSize: options.fixedSize,
        orderedGrid: false,
        columns: 8,
      },
      undefined,
    )

    if (packingAbortController?.signal.aborted) {
      return
    }

    const pageResults = results.map((result) => ({
      pageIndex: result.pageIndex,
      list: result.rectangles,
      maxWidth: result.width,
      maxHeight: result.height,
    }))

    await processPackingResults(pageResults, options, signal)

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

async function processPackingResults(
  pageResults: {
    pageIndex: number
    list: TextRectangle[]
    maxWidth: number
    maxHeight: number
  }[],
  options: { auto: boolean; fixedSize: boolean; page: number },
  signal?: AbortSignal,
): Promise<void> {
  assignGlyphPositions(pageResults)
  calculateAndSetDimensions(pageResults)
  if (layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE) {
    setPackCanvases([])
    setPackFailed(true)
    return
  }
  await generatePageCanvases(options.page, signal)
  if (signal?.aborted) return
  handleFailedGlyphs(pageResults)
  updateUIState(pageResults, options.page)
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

async function generatePageCanvases(pageCount: number, signal?: AbortSignal): Promise<void> {
  const layout = layoutStore$.layout.get()
  const sourceCanvas = getSourceCanvas()
  const { padding } = layout
  const text = getProjectText()
  const glyphList = getGlyphList(text)

  const canvases = await Promise.all(Array.from({ length: pageCount }, async (_, pageIndex) => {
    const pageGlyphs = glyphList.filter((glyph) => glyph.page === pageIndex)
    const sources: HTMLCanvasElement[] = []
    const commands: DrawCommand[] = []
    const sourceIndex = (source: HTMLCanvasElement): number => {
      let index = sources.indexOf(source)
      if (index < 0) {
        index = sources.length
        sources.push(source)
      }
      return index
    }
    pageGlyphs.forEach((glyph) => {
      if (glyph.type === 'image') {
        // Use glyph directly — it's already the correct ImageGlyphData
        // from getGlyphList → getGlyphForLetter → findImageGlyph
        const source = (glyph as ImageGlyphData).source
        if (source && glyph.width > 0 && glyph.height > 0) {
          commands.push({ source: sourceIndex(source), sx: 0, sy: 0, sw: source.width, sh: source.height,
            dx: glyph.x + padding, dy: glyph.y + padding, dw: glyph.width, dh: glyph.height })
        }
      } else if (sourceCanvas && glyph.canvasX !== undefined) {
        commands.push({ source: sourceIndex(sourceCanvas), sx: glyph.canvasX, sy: glyph.canvasY,
          sw: glyph.width, sh: glyph.height, dx: glyph.x + padding, dy: glyph.y + padding,
          dw: glyph.width, dh: glyph.height })
      }
    })
    return composeCanvas(layout.packWidth, layout.packHeight, sources, commands, true)
  }))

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

function createStyleConfig(group?: GlyphGroup, scale = 1): StyleConfig {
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
function toGlyphRenderConfig(config: StyleConfig): GlyphRenderConfig {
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

export async function renderGlyphGroups(scale = 1, signal?: AbortSignal): Promise<{
  canvas: HTMLCanvasElement
  glyphs: Map<string, ReturnType<typeof toGlyphInfoUpdates>[number]>
}> {
  const groups = projectStore$.glyphGroups.get()
  const spaceIsAssigned = groups.some((group) => group.text.includes(' '))
  const plans = groups.length > 0
    ? groups.map((group, index) => ({ group, letters: Array.from(new Set(`${index === 0 && !spaceIsAssigned ? ' ' : ''}${group.text}`)) }))
    : [{ group: undefined, letters: Array.from(new Set(` ${getProjectText()}`)) }]
  const results: Array<{ canvas: HTMLCanvasElement; glyphs: ReturnType<typeof getFontGlyphs>['glyphs'] }> = []

  for (const { group, letters } of plans) {
    if (letters.length === 0) continue
    const styleOptions = toGlyphRenderConfig(createStyleConfig(group, scale))
    const result = letters.length > PERFORMANCE_THRESHOLDS.PROGRESSIVE_THRESHOLD
      ? await getFontGlyphsProgressive(letters, styleOptions, {
          batchSize: PERFORMANCE_THRESHOLDS.BATCH_SIZE,
          signal,
        })
      : getFontGlyphs(letters, styleOptions)
    if (signal?.aborted) throw new DOMException('Rendering cancelled', 'AbortError')
    results.push(result)
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, ...results.map((result) => result.canvas.width))
  canvas.height = Math.max(1, results.reduce((height, result) => height + result.canvas.height, 0))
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
  return { canvas, glyphs }
}

export async function packStyle(): Promise<void> {
  if (glyphRenderingAbortController) {
    glyphRenderingAbortController.abort()
  }

  glyphRenderingAbortController = new AbortController()
  const signal = glyphRenderingAbortController.signal

  setRenderingState(true)
  getPackingEngine().cancelPacking()

  try {
    const imageGlyphs = glyphStore$.imageGlyphs.get()
    const style = styleStore$.style.get()
    const renderedImages = await Promise.all(imageGlyphs.map((glyph) => glyph.rawSource
      ? renderImageGlyphEffectsAsync(glyph.rawSource, glyph.effectFlags, style, glyph.scale)
      : null))
    if (signal.aborted) return
    batch(() => {
      imageGlyphs.forEach((glyph, index) => {
        const rendered = renderedImages[index]
        if (!rendered) return
        const { canvas, padding } = rendered
        glyphStore$.imageGlyphs[index].set({
          ...glyphStore$.imageGlyphs[index].get(),
          source: opaqueObject(canvas),
          src: canvas.toDataURL(),
          width: canvas.width,
          height: canvas.height,
          trimOffsetLeft: Math.round(glyph.naturalTrimOffsetLeft * glyph.scale) + padding,
          trimOffsetTop: Math.round(glyph.naturalTrimOffsetTop * glyph.scale) + padding,
        })
      })
      incrementGlyphDataVersion()
    })
    const { canvas, glyphs } = await renderGlyphGroups(1, signal)
    if (signal.aborted) return
    batchUpdateGlyphInfo(toGlyphInfoUpdates(glyphs))
    setSourceCanvas(canvas)
    throttlePack()
  } catch (error) {
    if (!isCancelError(error)) {
      console.error('[Packing] Failed to render glyphs:', error)
    }
  } finally {
    if (glyphRenderingAbortController?.signal === signal) setRenderingState(false)
  }
}

const THROTTLE_INTERVAL = 300
const DEBOUNCE_DELAY = 200

export function throttlePack(): void {
  const currentTimer = getPackTimer()
  if (currentTimer) {
    window.clearTimeout(currentTimer)
  }

  const elapsed = Date.now() - getPackLastExecuteTime()

  if (elapsed >= THROTTLE_INTERVAL) {
    // Enough time since last execution, fire immediately (via setTimeout(0) for batch propagation)
    const timer = window.setTimeout(() => {
      setPackLastExecuteTime(Date.now())
      pack()
    }, 0)
    setPackTimer(timer)
  } else {
    // Trailing debounce ensures the last change in a burst also triggers pack
    const timer = window.setTimeout(() => {
      setPackLastExecuteTime(Date.now())
      pack()
    }, DEBOUNCE_DELAY)
    setPackTimer(timer)
  }
  // Key fix: do NOT reset lastExecuteTime here - only update when pack() actually runs
}

export function cancelAllOperations(): void {
  clearPackTimer()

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

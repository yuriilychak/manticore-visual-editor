import { GuillotineBinPack } from 'rectangle-packer'

/** A rectangle that can be placed on a texture atlas page. */
export interface PackableRectangle {
  width: number
  height: number
  x: number
  y: number
}

export interface PackingOptions {
  auto: boolean
  width: number
  height: number
  spacing: number
  padding: number
  page: number
  fixedSize: boolean
  orderedGrid: boolean
  columns: number
}

export interface PackingResult<T extends PackableRectangle> {
  pageIndex: number
  rectangles: T[]
  width: number
  height: number
}

export type PackingProgressCallback = (completed: number, total: number) => void

export function packFixedPages<T extends PackableRectangle>(
  pageGroups: T[][],
  options: PackingOptions,
  onProgress?: PackingProgressCallback,
  signal?: AbortSignal,
): PackingResult<T>[] {
  const results: PackingResult<T>[] = []

  pageGroups.forEach((pageGlyphs, pageIndex) => {
    if (signal?.aborted) throw new Error('Packing cancelled')
    if (pageGlyphs.length === 0) {
      results.push({ pageIndex, rectangles: [], width: 0, height: 0 })
      return
    }

    const packer = new GuillotineBinPack<T>(
      options.width + options.spacing,
      options.height + options.spacing,
    )
    packer.InsertSizes([...pageGlyphs], true, 1, 1)

    if (pageGlyphs.length !== packer.usedRectangles.length) {
      results.push({
        pageIndex,
        rectangles: [],
        width: options.width,
        height: options.height,
      })
    } else {
      let width = options.width
      let height = options.height
      if (!options.fixedSize) {
        width = Math.max(...packer.usedRectangles.map((rect) => rect.x + rect.width)) - options.spacing
        height = Math.max(...packer.usedRectangles.map((rect) => rect.y + rect.height)) - options.spacing
      }
      results.push({ pageIndex, rectangles: packer.usedRectangles, width, height })
    }
    onProgress?.(pageIndex + 1, pageGroups.length)
  })
  return results
}

export function packOrderedGridPages<T extends PackableRectangle>(
  pageGroups: T[][],
  options: PackingOptions,
  onProgress?: PackingProgressCallback,
  signal?: AbortSignal,
): PackingResult<T>[] {
  const results: PackingResult<T>[] = []
  const columns = Math.max(1, options.columns)

  pageGroups.forEach((pageGlyphs, pageIndex) => {
    if (signal?.aborted) throw new Error('Packing cancelled')
    if (pageGlyphs.length === 0) {
      results.push({ pageIndex, rectangles: [], width: 0, height: 0 })
      return
    }
    const cellWidth = Math.max(...pageGlyphs.map((glyph) => glyph.width)) + options.spacing
    const cellHeight = Math.max(...pageGlyphs.map((glyph) => glyph.height)) + options.spacing
    const actualColumns = Math.min(columns, pageGlyphs.length)
    const totalRows = Math.ceil(pageGlyphs.length / actualColumns)
    pageGlyphs.forEach((glyph, index) => {
      glyph.x = (index % actualColumns) * cellWidth
      glyph.y = Math.floor(index / actualColumns) * cellHeight
    })
    const contentWidth = actualColumns * cellWidth - options.spacing
    const contentHeight = totalRows * cellHeight - options.spacing
    const overflows = !options.auto && (contentWidth > options.width || contentHeight > options.height)
    results.push(overflows
      ? { pageIndex, rectangles: [], width: options.width, height: options.height }
      : {
          pageIndex,
          rectangles: pageGlyphs,
          width: !options.auto && options.fixedSize ? options.width : contentWidth,
          height: !options.auto && options.fixedSize ? options.height : contentHeight,
        })
    onProgress?.(pageIndex + 1, pageGroups.length)
  })
  return results
}

interface FreeRectangle {
  x: number
  y: number
  width: number
  height: number
}

function contains(outer: FreeRectangle, inner: FreeRectangle): boolean {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
}

function packMaxRects<T extends PackableRectangle>(list: T[], size: number): T[] {
  const free: FreeRectangle[] = [{ x: 0, y: 0, width: size, height: size }]
  const placed: T[] = []

  for (const rectangle of list) {
    let bestIndex = -1
    let bestShortSide = Infinity
    let bestLongSide = Infinity

    free.forEach((space, index) => {
      if (rectangle.width > space.width || rectangle.height > space.height) return
      const remainingWidth = space.width - rectangle.width
      const remainingHeight = space.height - rectangle.height
      const shortSide = Math.min(remainingWidth, remainingHeight)
      const longSide = Math.max(remainingWidth, remainingHeight)
      if (shortSide < bestShortSide || (shortSide === bestShortSide && longSide < bestLongSide)) {
        bestIndex = index
        bestShortSide = shortSide
        bestLongSide = longSide
      }
    })

    if (bestIndex < 0) return []

    const position = free[bestIndex]
    const used = { ...rectangle, x: position.x, y: position.y }
    placed.push(used)

    const nextFree: FreeRectangle[] = []
    for (const space of free) {
      if (used.x >= space.x + space.width || used.x + used.width <= space.x ||
        used.y >= space.y + space.height || used.y + used.height <= space.y) {
        nextFree.push(space)
        continue
      }

      if (used.x > space.x) nextFree.push({ x: space.x, y: space.y, width: used.x - space.x, height: space.height })
      if (used.x + used.width < space.x + space.width) nextFree.push({
        x: used.x + used.width,
        y: space.y,
        width: space.x + space.width - used.x - used.width,
        height: space.height,
      })
      if (used.y > space.y) nextFree.push({ x: space.x, y: space.y, width: space.width, height: used.y - space.y })
      if (used.y + used.height < space.y + space.height) nextFree.push({
        x: space.x,
        y: used.y + used.height,
        width: space.width,
        height: space.y + space.height - used.y - used.height,
      })
    }

    free.length = 0
    nextFree.forEach((space, index) => {
      if (!nextFree.some((other, otherIndex) =>
        otherIndex !== index && contains(other, space) &&
        (!contains(space, other) || otherIndex < index))) {
        free.push(space)
      }
    })
  }

  return placed
}

/** Find the smallest power-of-two square that fits all rectangles using MaxRects. */
export function packAuto<T extends PackableRectangle>(list: T[]): T[] {
  if (list.length === 0) return []
  if (list.length === 1) return [{ ...list[0], x: 0, y: 0 }]

  const sorted = [...list].sort((a, b) => b.width * b.height - a.width * a.height)
  const area = sorted.reduce((total, { width, height }) => total + width * height, 0)
  const largestSide = Math.max(...sorted.map(({ width, height }) => Math.max(width, height)))
  let size = 2 ** Math.ceil(Math.log2(Math.max(largestSide, Math.sqrt(area), 1)))

  while (true) {
    const placed = packMaxRects(sorted, size)
    if (placed.length === list.length) return placed
    size *= 2
  }
}

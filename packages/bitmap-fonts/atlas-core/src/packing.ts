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

/** Find a compact square packing for automatic atlas sizing. */
export function packAuto<T extends PackableRectangle>(list: T[]): T[] {
  if (list.length === 0) return []
  if (list.length === 1) return [{ ...list[0], x: 0, y: 0 }]

  let min = Math.max(
    ...list.map(({ width, height }) => Math.min(width, height)),
  )
  const area = list.reduce((total, { width, height }) => total + width * height, 0)
  const sumWidth = list.reduce((total, { width }) => total + width, 0)
  const sumHeight = list.reduce((total, { height }) => total + height, 0)
  let max = Math.min(Math.ceil(Math.sqrt(area)) * 2, Math.max(sumWidth, sumHeight))
  if (max < min) max = Math.max(sumWidth, sumHeight)

  let placed: T[] = []
  while (true) {
    const size = min + Math.ceil((max - min) / 2)
    const packer = new GuillotineBinPack<T>(size, size)
    packer.InsertSizes([...list], true, 1, 1)
    if (max - min < 2) return placed.length === list.length ? placed : packer.usedRectangles
    if (packer.usedRectangles.length < list.length) min += Math.ceil((max - min) / 2)
    else {
      placed = packer.usedRectangles
      max -= Math.floor((max - min) / 2)
    }
  }
}

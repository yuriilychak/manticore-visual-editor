import { packRectangles } from 'maxrects-packer/rectangles'

/** A rectangle that can be placed on a texture atlas page. */
export interface PackableRectangle {
  width: number
  height: number
  x: number
  y: number
}

export interface PackingResult<T extends PackableRectangle> {
  pageIndex: number
  rectangles: T[]
  width: number
  height: number
}

export type PackingProgressCallback = (completed: number, total: number) => void

/** Find the smallest power-of-two square that fits all rectangles using MaxRects. */
export function packAuto<T extends PackableRectangle>(list: T[]): T[] {
  if (list.length === 0) return []
  if (list.length === 1) return [{ ...list[0], x: 0, y: 0 }]

  const area = list.reduce((total, { width, height }) => total + width * height, 0)
  const largestSide = Math.max(...list.map(({ width, height }) => Math.max(width, height)))
  let size = 2 ** Math.ceil(Math.log2(Math.max(largestSide, Math.sqrt(area), 1)))
  const rectangles = list.map(({ width, height }, id) => ({ id, width, height }))

  while (true) {
    const placed = packRectangles(rectangles, size, false)
    if (placed) return placed.map(({ id, x, y }) => ({ ...list[id], x, y }))
    size *= 2
  }
}

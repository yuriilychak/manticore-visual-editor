export interface BitmapFontLevel {
  size: number
  lineHeight: number
  file: string
}

export interface BitmapFontFamily {
  version: 1
  baseSize: number
  selection: 'nearest-logarithmic'
  atlas: string
  levels: BitmapFontLevel[]
}

/** Sizes are powers of two away from the project's unified output size. */
export function getMipSizes(baseSize: number, minSize: number, maxSize: number): number[] {
  const base = Math.max(1, Math.round(baseSize))
  const min = Math.max(1, Math.round(minSize))
  const max = Math.max(min, Math.round(maxSize))
  const sizes = new Set([base])

  for (let divisor = 2; divisor <= base; divisor *= 2) {
    const size = Math.max(1, Math.round(base / divisor))
    if (size < min) break
    sizes.add(size)
    if (size === 1) break
  }
  for (let multiplier = 2; base * multiplier <= max; multiplier *= 2) {
    sizes.add(base * multiplier)
  }
  return [...sizes].sort((a, b) => a - b)
}

/** Select the raster whose scale is closest to the requested drawing size. */
export function selectBitmapFontLevel(family: BitmapFontFamily, requestedSize: number): BitmapFontLevel {
  if (family.levels.length === 0) throw new Error('Bitmap font family has no levels')
  const size = Math.max(1, requestedSize)
  return family.levels.reduce((best, level) =>
    Math.abs(Math.log(level.size / size)) < Math.abs(Math.log(best.size / size)) ? level : best)
}

import type { CanvasSource } from '@bitmap-font/store/types'

/** Mark low-alpha pixels connected to an image edge. */
function exterior(alpha: Uint8ClampedArray, width: number, height: number, limit: number): Uint8Array {
  const seen = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  let head = 0
  let tail = 0
  const visit = (x: number, y: number): void => {
    const index = y * width + x
    if (seen[index] || alpha[index * 4 + 3] > limit) return
    seen[index] = 1
    queue[tail++] = index
  }
  for (let x = 0; x < width; x++) {
    visit(x, 0)
    visit(x, height - 1)
  }
  for (let y = 0; y < height; y++) {
    visit(0, y)
    visit(width - 1, y)
  }
  while (head < tail) {
    const index = queue[head++]
    const x = index % width
    const y = Math.floor(index / width)
    if (x > 0) visit(x - 1, y)
    if (x + 1 < width) visit(x + 1, y)
    if (y > 0) visit(x, y - 1)
    if (y + 1 < height) visit(x, y + 1)
  }
  return seen
}

/** Fill antialiasing seams inside an outline without closing glyph counters. */
export function fillOutlineInterior(outline: OffscreenCanvas, fill: CanvasSource, x: number, y: number): void {
  if (!outline.width || !outline.height) return
  const { width, height } = outline
  const context = outline.getContext('2d', { willReadFrequently: true })
  if (!context) return
  context.drawImage(fill, x, y)
  const pixels = context.getImageData(0, 0, width, height)

  const alignedFill = new OffscreenCanvas(width, height)
  const fillContext = alignedFill.getContext('2d', { willReadFrequently: true })
  if (!fillContext) return
  fillContext.drawImage(fill, x, y)
  const fillPixels = fillContext.getImageData(0, 0, width, height).data

  const outsideOutline = exterior(pixels.data, width, height, 96)
  const outsideFill = exterior(fillPixels, width, height, 8)
  const counter = new Uint8Array(width * height)
  for (let index = 0; index < counter.length; index++) {
    if (fillPixels[index * 4 + 3] <= 8 && !outsideFill[index]) counter[index] = 1
  }

  // Keep the antialiased edge around each counter as well as its clear center.
  const protectedPixels = new Uint8Array(counter)
  for (let index = 0; index < counter.length; index++) {
    if (!counter[index]) continue
    const x = index % width
    const y = Math.floor(index / width)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx
      const ny = y + dy
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) protectedPixels[ny * width + nx] = 1
    }
  }

  for (let index = 0; index < width * height; index++) {
    if (outsideOutline[index] || protectedPixels[index]) continue
    const x = index % width
    const y = Math.floor(index / width)
    const touchesOutside = (x > 0 && outsideOutline[index - 1]) ||
      (x + 1 < width && outsideOutline[index + 1]) ||
      (y > 0 && outsideOutline[index - width]) ||
      (y + 1 < height && outsideOutline[index + width])
    if (touchesOutside) continue
    const offset = index * 4
    pixels.data[offset] = 255
    pixels.data[offset + 1] = 255
    pixels.data[offset + 2] = 255
    pixels.data[offset + 3] = 255
  }
  context.putImageData(pixels, 0, 0)
}

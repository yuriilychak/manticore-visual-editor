import { findAlphaBounds } from 'image-polygonizer/alpha-bounds'
import type { TrimInfo } from './types.js'

export default function getTrimImageInfo(
  image: HTMLImageElement,
  threshold = 0,
  skipTrim = false,
): TrimInfo {
  const width = image.naturalWidth
  const height = image.naturalHeight

  const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Failed to get 2d context')

  // Guard: 0x0 image (corrupted file) — skip getImageData entirely
  if (width === 0 || height === 0) {
    canvas.width = 1
    canvas.height = 1
    return {
      canvas,
      width: 0,
      height: 0,
      trimOffsetLeft: 0,
      trimOffsetTop: 0,
    }
  }

  ctx.drawImage(image, 0, 0)

  if (skipTrim) {
    return { canvas, width, height, trimOffsetLeft: 0, trimOffsetTop: 0 }
  }

  const imageData = ctx.getImageData(0, 0, width, height)
  const bounds = findAlphaBounds(imageData.data, width, { x: 0, y: 0, width, height }, threshold)

  // Guard: fully transparent image — avoid 0x0 canvas and invalid drawImage offsets
  if (bounds.width === 0 || bounds.height === 0) {
    canvas.width = 1
    canvas.height = 1
    return {
      canvas,
      width: 0,
      height: 0,
      trimOffsetLeft: 0,
      trimOffsetTop: 0,
    }
  }

  canvas.width = bounds.width
  canvas.height = bounds.height
  ctx.drawImage(image, -bounds.x, -bounds.y)

  return {
    canvas,
    width: bounds.width,
    height: bounds.height,
    trimOffsetLeft: -bounds.x,
    trimOffsetTop: -bounds.y,
  }
}

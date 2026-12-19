import { findAlphaBounds } from 'image-polygonizer/alpha-bounds'

export default class TrimInfo {
  readonly #canvas: OffscreenCanvas
  readonly #data = new Int16Array(4)

  get canvas(): OffscreenCanvas {
    return this.#canvas
  }

  get width(): number {
    return this.#data[0]
  }

  set width(value: number) {
    this.#data[0] = value
  }

  get height(): number {
    return this.#data[1]
  }

  set height(value: number) {
    this.#data[1] = value
  }

  get trimOffsetLeft(): number {
    return this.#data[2]
  }

  set trimOffsetLeft(value: number) {
    this.#data[2] = value
  }

  get trimOffsetTop(): number {
    return this.#data[3]
  }

  set trimOffsetTop(value: number) {
    this.#data[3] = value
  }

  constructor(image: HTMLImageElement, threshold = 0, skipTrim = false) {
    const width = image.naturalWidth
    const height = image.naturalHeight

    this.#canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height))
    const ctx = this.#canvas.getContext('2d')
    if (!ctx) throw new Error('Failed to get 2d context')

    // Guard: 0x0 image (corrupted file) — skip getImageData entirely
    if (width === 0 || height === 0) return

    ctx.drawImage(image, 0, 0)

    if (skipTrim) {
      this.width = width
      this.height = height
      return
    }

    const imageData = ctx.getImageData(0, 0, width, height)
    const bounds = findAlphaBounds(imageData.data, width, { x: 0, y: 0, width, height }, threshold)

    // Guard: fully transparent image — avoid 0x0 canvas and invalid drawImage offsets
    if (bounds.width === 0 || bounds.height === 0) {
      this.#canvas.width = 1
      this.#canvas.height = 1
      return
    }

    this.#canvas.width = bounds.width
    this.#canvas.height = bounds.height
    ctx.drawImage(image, -bounds.x, -bounds.y)

    this.width = bounds.width
    this.height = bounds.height
    this.trimOffsetLeft = -bounds.x
    this.trimOffsetTop = -bounds.y
  }
}

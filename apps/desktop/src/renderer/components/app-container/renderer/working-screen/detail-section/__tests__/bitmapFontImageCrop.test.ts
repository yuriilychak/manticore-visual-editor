import { expect, jest, test } from '@jest/globals'
import { findAlphaBounds } from 'image-polygonizer/alpha-bounds'
import getTrimImageInfo from '../../../../../../../../../../packages/bitmap-fonts/browser-core/src/getTrimImageInfo'

test('transparent top and left margins move content into the cropped canvas', () => {
  const pixels = new Uint8ClampedArray(4 * 3 * 4)
  pixels[(1 * 4 + 2) * 4 + 3] = 255
  pixels[(2 * 4 + 3) * 4 + 3] = 255
  const drawImage = jest.fn()
  const originalCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas')
  class MockOffscreenCanvas {
    constructor(public width: number, public height: number) {}
    getContext() { return { drawImage, getImageData: () => ({ data: pixels, width: 4, height: 3 }) } }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: MockOffscreenCanvas })

  try {
    const result = getTrimImageInfo({ naturalWidth: 4, naturalHeight: 3 } as HTMLImageElement)
    expect(result).toMatchObject({ width: 2, height: 2, trimOffsetLeft: -2, trimOffsetTop: -1 })
    expect(result.canvas.width).toBe(2)
    expect(result.canvas.height).toBe(2)
    expect(drawImage).toHaveBeenLastCalledWith(expect.anything(), -2, -1)
  } finally {
    if (originalCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalCanvas)
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas')
  }
})

test('alpha bounds respect a buffer region and threshold', () => {
  const pixels = new Uint8ClampedArray(6 * 4 * 4)
  pixels[(1 * 6 + 2) * 4 + 3] = 10
  pixels[(2 * 6 + 3) * 4 + 3] = 255
  const region = { x: 1, y: 1, width: 4, height: 2 }

  expect(findAlphaBounds(pixels, 6, region, 10)).toEqual({ x: 2, y: 1, width: 1, height: 1 })
  expect(findAlphaBounds(pixels, 6, region, 255)).toEqual({ x: 4, y: 2, width: 0, height: 0 })
})

import { expect, jest, test } from '@jest/globals'
import getTrimImageInfo from '../../../../../../../../../../packages/bitmap-fonts/browser-core/src/getTrimImageInfo'

test('transparent top and left margins move content into the cropped canvas', () => {
  const pixels = new Uint8ClampedArray(4 * 3 * 4)
  pixels[(1 * 4 + 2) * 4 + 3] = 255
  pixels[(2 * 4 + 3) * 4 + 3] = 255
  const drawImage = jest.fn()
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage, getImageData: () => ({ data: pixels, width: 4, height: 3 }) }),
  } as unknown as HTMLCanvasElement
  const createElement = jest.spyOn(document, 'createElement').mockReturnValue(canvas as never)

  try {
    const result = getTrimImageInfo({ naturalWidth: 4, naturalHeight: 3 } as HTMLImageElement)
    expect(result).toMatchObject({ width: 2, height: 2, trimOffsetLeft: -2, trimOffsetTop: -1 })
    expect(canvas.width).toBe(2)
    expect(canvas.height).toBe(2)
    expect(drawImage).toHaveBeenLastCalledWith(expect.anything(), -2, -1)
  } finally {
    createElement.mockRestore()
  }
})

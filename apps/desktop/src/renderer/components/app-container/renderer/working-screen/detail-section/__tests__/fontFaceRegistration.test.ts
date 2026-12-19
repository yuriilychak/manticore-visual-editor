import { expect, jest, test } from '@jest/globals'
import FontCache from '../../../../../../../../../../packages/bitmap-fonts/browser-core/src/FontCache'

test('registering another attached font keeps the first font face available', async () => {
  class MockFontFace {
    constructor(
      readonly family: string,
      readonly source: Uint8Array,
      readonly descriptors: FontFaceDescriptors,
    ) {}

    async load() {
      return this
    }
  }
  Object.defineProperty(globalThis, 'FontFace', {
    configurable: true,
    value: MockFontFace,
  })
  const add = jest.fn((face: FontFace) => face)
  const remove = jest.fn((face: FontFace) => face)
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { add, delete: remove },
  })
  FontCache.instance.clear()
  const firstBytes = new Uint8Array([1, 2])
  const secondBytes = new Uint8Array([3, 4])
  await FontCache.instance.load('First Family', firstBytes)
  await FontCache.instance.load('Second Family', secondBytes.buffer, true)

  expect(add).toHaveBeenCalledTimes(2)
  expect(add.mock.calls[0][0]).toMatchObject({
    family: 'First Family',
    source: firstBytes,
  })
  expect(add.mock.calls[1][0]).toMatchObject({
    family: 'Second Family',
    source: secondBytes,
    descriptors: { weight: '1 999', stretch: '25% 200%' },
  })
  expect(remove).not.toHaveBeenCalled()

  FontCache.instance.clear()
  expect(remove).toHaveBeenCalledTimes(2)
})

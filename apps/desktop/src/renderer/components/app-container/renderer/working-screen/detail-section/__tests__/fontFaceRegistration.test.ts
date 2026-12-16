import { expect, jest, test } from '@jest/globals'
import updateFontFace, { clearFontFaces } from '../../../../../../../../../../packages/bitmap-fonts/browser-core/src/updateFontFace'

test('registering another attached font keeps the first font face available', async () => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { load: jest.fn(async () => []) },
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: jest.fn(),
  })

  clearFontFaces()
  await updateFontFace('First Family', 'blob:first')
  await updateFontFace('Second Family', 'blob:second')

  const rules = Array.from(document.head.querySelectorAll('style'))
    .map((style) => style.textContent ?? '')
    .find((text) => text.includes('First Family'))
  expect(rules).toContain('Second Family')

  clearFontFaces()
})

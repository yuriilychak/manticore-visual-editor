import { expect, test } from '@jest/globals'

import { repairLegacyTrueType } from '../../../../../../../../../../packages/bitmap-fonts/browser-core/src/repairLegacyTrueType'

test('repacks overlapping legacy tables and repairs cmap and kern headers', () => {
  const source = new Uint8Array(114)
  const view = new DataView(source.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(4, 3)
  const entries = [
    { tag: 0x68656164, offset: 60, length: 12 },
    { tag: 0x636d6170, offset: 70, length: 20 },
    { tag: 0x6b65726e, offset: 90, length: 24 },
  ]
  entries.forEach(({ tag, offset, length }, index) => {
    view.setUint32(12 + index * 16, tag)
    view.setUint32(12 + index * 16 + 8, offset)
    view.setUint32(12 + index * 16 + 12, length)
  })
  view.setUint16(72, 1) // cmap subtable count
  view.setUint32(78, 12) // cmap subtable offset
  view.setUint16(82, 0) // cmap format 0
  view.setUint16(86, 1) // invalid cmap language
  view.setUint16(92, 1) // kern subtable count
  view.setUint16(94, 0)
  view.setUint16(96, 20)
  view.setUint16(98, 1)
  view.setUint16(100, 1) // one pair

  const repaired = repairLegacyTrueType(source)!
  const result = new DataView(repaired.buffer)
  const offsets = entries.map((_, index) => result.getUint32(12 + index * 16 + 8))
  expect(offsets[1]).toBeGreaterThanOrEqual(offsets[0] + 12)
  expect(offsets[2]).toBeGreaterThanOrEqual(offsets[1] + 20)
  expect(result.getUint16(offsets[1] + 16)).toBe(0)
  expect(result.getUint16(offsets[2] + 12)).toBe(6)
  expect(result.getUint16(offsets[2] + 14)).toBe(0)
  expect(result.getUint16(offsets[2] + 16)).toBe(0)
})

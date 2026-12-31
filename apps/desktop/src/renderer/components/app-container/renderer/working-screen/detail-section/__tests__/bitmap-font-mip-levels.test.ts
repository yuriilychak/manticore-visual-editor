import { expect, test } from '@jest/globals'

import { getMipSizes, selectBitmapFontLevel } from '../../../../../../../../../../packages/bitmap-fonts/export-core/adapter/scripts/fixtures/mipLevels'

test('mip levels only appear after the range spans a power of two', () => {
  expect(getMipSizes(72, 72, 72)).toEqual([72])
  expect(getMipSizes(72, 40, 100)).toEqual([72])
  expect(getMipSizes(72, 10, 200)).toEqual([18, 36, 72, 144])
  expect(getMipSizes(72, 9, 255)).toEqual([9, 18, 36, 72, 144])
  expect(getMipSizes(73, 9, 255)).toEqual([9, 18, 37, 73, 146])
  expect(getMipSizes(24, 1, 128)).toEqual([6, 12, 24, 48, 96])
})

test('font family chooses the nearest raster size', () => {
  const family = {
    version: 1 as const,
    baseSize: 64,
    selection: 'nearest-logarithmic' as const,
    atlas: 'font.png',
    levels: [
      { size: 16, lineHeight: 20, file: 'font-16px.fnt' },
      { size: 32, lineHeight: 40, file: 'font-32px.fnt' },
      { size: 64, lineHeight: 80, file: 'font-64px.fnt' },
    ],
  }
  expect(selectBitmapFontLevel(family, 35).size).toBe(32)
  expect(selectBitmapFontLevel(family, 55).size).toBe(64)
})

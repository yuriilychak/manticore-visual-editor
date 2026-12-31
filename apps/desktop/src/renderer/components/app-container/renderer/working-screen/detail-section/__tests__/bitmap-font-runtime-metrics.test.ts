import { expect, test } from '@jest/globals'
import type { ExportProjectData } from '@snowb/export-core'
import type { AdaptedFont } from '@snowb/font-core'

import { getRuntimeGlyphMetrics, getRuntimeKerning } from '../../../../../../../../../../packages/bitmap-fonts/export-core/adapter/scripts/fixtures/runtimeMetrics'

const project = (): ExportProjectData => ({
  name: 'Example',
  style: { font: { mainFamily: 'Example', opentype: null, size: 16, lineHeight: 1, top: 0, alphabetic: 12 } },
  layout: { page: 1, padding: 0, spacing: 0 },
  globalAdjustMetric: { xAdvance: 0.111, xOffset: 0.111, yOffset: -0.111 },
  glyphList: [{
    letter: 'A', x: 2, y: 3, page: 0, width: 5, height: 6,
    fontWidth: 7.234, trimOffsetTop: 0, trimOffsetLeft: 0,
    adjustMetric: { xAdvance: 0.111, xOffset: 0.111, yOffset: -0.111 },
    kerning: { V: -0.1234 },
  }],
  ui: { width: 64, height: 64 },
  packCanvases: null,
})

test('runtime metrics and manual kerning preserve hundredth-pixel precision', () => {
  const data = project()
  expect(getRuntimeGlyphMetrics(data, data.glyphList[0])).toEqual({ advance: 7.46, xOffset: 0.22, yOffset: -0.22 })
  expect(getRuntimeKerning(data).get(65)).toEqual([{ target: 86, amount: -0.12 }])
  data.glyphList[0].groupYOffset = 2
  expect(getRuntimeGlyphMetrics(data, data.glyphList[0]).yOffset).toBe(1.78)
})

test('runtime image advance accounts for ink extending past the nominal width', () => {
  const data = project()
  data.globalAdjustMetric = { xAdvance: 0, xOffset: 0, yOffset: 0 }
  const glyph = data.glyphList[0]
  Object.assign(glyph, { type: 'image', width: 10, height: 10, fontWidth: 20, trimOffsetLeft: -5,
    adjustMetric: { xAdvance: 0, xOffset: 8, yOffset: 0 } })
  expect(getRuntimeGlyphMetrics(data, glyph)).toMatchObject({ advance: 23, xOffset: 13 })
})

test('runtime kerning uses each glyph group font size', () => {
  const makeFont = (value: number): AdaptedFont => ({
    unitsPerEm: 1000,
    charToGlyphIndex: (letter: string) => letter.codePointAt(0) ?? 0,
    getKerningValue: () => value,
  }) as unknown as AdaptedFont
  const data = project()
  data.glyphList = []
  data.glyphFonts = [
    { text: 'A', size: 10, opentype: makeFont(100) },
    { text: 'Б', size: 20, opentype: makeFont(100) },
  ]
  expect(getRuntimeKerning(data)).toEqual(new Map([
    [65, [{ target: 65, amount: 1 }]],
    [1041, [{ target: 1041, amount: 2 }]],
  ]))
})

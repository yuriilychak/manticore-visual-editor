import { expect, test } from '@jest/globals'
import toBmfInfo from '../../../../../../../../../../packages/bitmap-fonts/export-core/src/toBmfInfo'
import type { ExportProjectData } from '../../../../../../../../../../packages/bitmap-fonts/export-core/src/type'
import type { AdaptedFont } from '../../../../../../../../../../packages/bitmap-fonts/font-core/src/adapter'

test('exports glyph placement and kerning to hundredth-pixel precision', () => {
  const project: ExportProjectData = {
    name: 'Example',
    outputFont: { size: 24, lineHeight: 30 },
    style: { font: { mainFamily: 'Example', opentype: null, size: 16, lineHeight: 1, top: 0, alphabetic: 12 } },
    layout: { page: 1, padding: 0, spacing: 0, packWidth: 64, packHeight: 64 },
    globalAdjustMetric: { xAdvance: 0.111, xOffset: 0.111, yOffset: -0.111 },
    glyphList: [{
      letter: 'A', x: 2, y: 3, page: 0, width: 5, height: 6,
      fontWidth: 7.234, trimOffsetTop: 0, trimOffsetLeft: 0,
      adjustMetric: { xAdvance: 0.111, xOffset: 0.111, yOffset: -0.111 },
      kerning: { V: -0.1234 },
    }],
    ui: { width: 64, height: 64 },
    packCanvases: null,
  }

  const result = toBmfInfo(project)
  expect(result.chars.list[0]).toMatchObject({ x: 2, y: 3, xoffset: 0.22, yoffset: -0.22, xadvance: 7.46 })
  expect(result.kernings.list[0]).toMatchObject({ first: 65, second: 86, amount: -0.12 })
  expect(result.common.xFpBits).toBeUndefined()
  expect(result.info.size).toBe(24)
  expect(result.common.lineHeight).toBe(30)

  project.glyphList[0].groupYOffset = 2
  expect(toBmfInfo(project).chars.list[0].yoffset).toBe(1.78)
})

test('calculates automatic kerning within each glyph group using its own font size', () => {
  const makeFont = (value: number): AdaptedFont => ({
    unitsPerEm: 1000,
    charToGlyphIndex: (letter: string) => letter.codePointAt(0) ?? 0,
    getKerningValue: () => value,
  }) as unknown as AdaptedFont

  const project: ExportProjectData = {
    name: 'Grouped',
    style: { font: { mainFamily: 'First', opentype: null, size: 16, lineHeight: 1, top: 0, alphabetic: 12 } },
    layout: { page: 1, padding: 0, spacing: 0 },
    globalAdjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    glyphList: [],
    glyphFonts: [
      { text: 'A', size: 10, opentype: makeFont(100) },
      { text: 'Б', size: 20, opentype: makeFont(100) },
    ],
    ui: { width: 64, height: 64 },
    packCanvases: null,
  }

  const result = toBmfInfo(project)
  expect(result.kernings.list).toEqual([
    { first: 65, second: 65, amount: 1 },
    { first: 1041, second: 1041, amount: 2 },
  ])
})

import { getGlyphBaseAdvance } from '../../../../../../../../../../packages/bitmap-fonts/export-core/src/getGlyphBaseAdvance'
import toBmfInfo from '../../../../../../../../../../packages/bitmap-fonts/export-core/src/toBmfInfo'
import type { ExportProjectData } from '../../../../../../../../../../packages/bitmap-fonts/export-core/src/type'

test('image X offset extends glyph advance when its ink reaches the next glyph', () => {
  const image = {
    type: 'image' as const,
    letter: '★',
    x: 0,
    y: 0,
    page: 0,
    width: 10,
    height: 10,
    fontWidth: 20,
    trimOffsetLeft: -5,
    trimOffsetTop: 0,
    adjustMetric: { xAdvance: 0, xOffset: 8, yOffset: 0 },
    kerning: {},
  }
  expect(getGlyphBaseAdvance(image)).toBe(23)

  const project = {
    name: 'Image font',
    style: { font: { size: 20, lineHeight: 1, alphabetic: 20, top: 0, mainFamily: 'Test' } },
    layout: { padding: 0, spacing: 0, page: 1, packWidth: 32, packHeight: 32 },
    globalAdjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    glyphList: [image],
    ui: { width: 32, height: 32 },
  } as ExportProjectData
  const [char] = toBmfInfo(project).chars.list
  expect(char.xoffset).toBe(13)
  expect(char.xadvance).toBe(23)
})

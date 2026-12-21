import { afterEach, expect, jest, test } from '@jest/globals'
import { packAuto } from 'maxrects-packer/rectangles'

import { batchUpdateGlyphPositions, createFontGlyph, createImageGlyph, getGlyphList, getRectangleList, glyphStore$ } from '../BitmapFontDetails/editor/store/legend/glyphStore'
import { layoutStore$ } from '../BitmapFontDetails/editor/store/legend/stores/layoutStore'

jest.mock('../BitmapFontDetails/editor/store/legend/config', () => ({
  DEBUG_CONFIG: { logBatchUpdates: false },
  PERFORMANCE_THRESHOLDS: {},
}))

afterEach(() => {
  glyphStore$.imageGlyphs.set([])
  glyphStore$.glyphs.set({})
})

test('enabled image glyphs are packed even when absent from font text', async () => {
  const enabled = { ...createImageGlyph('★'), selected: true, width: 20, height: 12 }
  const disabled = { ...createImageGlyph('☆'), selected: false, width: 20, height: 12 }
  glyphStore$.imageGlyphs.set([enabled, disabled])
  glyphStore$.glyphs.A.set(createFontGlyph('A'))

  expect(getGlyphList('A').map((glyph) => glyph.letter)).toEqual(['A', '★'])
  expect(layoutStore$.layout.spacing.get()).toBe(1)
  expect(getRectangleList('A', 2)).toContainEqual(expect.objectContaining({ letter: '★', type: 'image', width: 24, height: 16 }))
  const [packed] = await packAuto(getRectangleList('A', 2).filter((rectangle) => rectangle.type === 'image'))
  expect(packed.uid).toBe(enabled.uid)
  batchUpdateGlyphPositions([{ letter: packed.letter, x: packed.x, y: packed.y, page: 0, type: packed.type, uid: packed.uid }])
  expect(glyphStore$.imageGlyphs[0].page.get()).toBe(0)
})

import {
  getPackCanvases,
  glyphStore$,
  resetGlyphStore,
  setPackCanvases,
} from '../BitmapFontDetails/editor/store/legend/glyphStore'

jest.mock('../BitmapFontDetails/editor/store/legend/config', () => ({
  DEBUG_CONFIG: { logBatchUpdates: false },
  PERFORMANCE_THRESHOLDS: {},
}))

afterEach(() => {
  resetGlyphStore()
  jest.restoreAllMocks()
})

test('stores multiple canvas pages without Legend State ID collisions', () => {
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {})
  const pages = [document.createElement('canvas'), document.createElement('canvas')]
  const nextPages = [document.createElement('canvas'), document.createElement('canvas')]
  const previousVersion = glyphStore$.packing.packCanvasesVersion.get()

  setPackCanvases(pages)

  expect(getPackCanvases()).toBe(pages)
  expect(glyphStore$.packing.packCanvasesVersion.get()).toBe(previousVersion + 1)

  setPackCanvases(nextPages)

  expect(getPackCanvases()).toBe(nextPages)
  expect(warning).not.toHaveBeenCalled()
  expect(pages.map(({ width, height }) => [width, height])).toEqual([[0, 0], [0, 0]])

  setPackCanvases([])
  expect(nextPages.map(({ width, height }) => [width, height])).toEqual([[0, 0], [0, 0]])
})

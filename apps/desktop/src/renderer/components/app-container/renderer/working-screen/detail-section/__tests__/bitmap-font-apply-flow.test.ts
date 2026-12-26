import { jest } from '@jest/globals'
import { createCanvas } from '@napi-rs/canvas'
import { TrimInfo } from '@snowb/browser-core'

import { addImages, applyImageGlyphConfig } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/actions/glyph-actions'
import { addGlyphGroup, applyGlyphGroup } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/actions/glyph-group-actions'
import { packStyle, throttlePack } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/actions/packing-actions'
import { createGlyphGroup } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/glyph-groups'
import { glyphStore$ } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/glyph-store'
import { projectStore$ } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/project-store'

import { createImageGlyph } from './image-glyph-fixture'

jest.mock('@snowb/browser-core', () => ({ TrimInfo: jest.fn() }))
jest.mock('../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/actions/packing-actions', () => ({ packStyle: jest.fn(), throttlePack: jest.fn() }))
jest.mock('../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/stores/style-store', () => ({ setFontSizeRange: jest.fn() }))

beforeEach(() => {
  jest.clearAllMocks()
  projectStore$.glyphGroups.set([createGlyphGroup('Latin', 'A')])
  projectStore$.current.text.set('A')
  glyphStore$.imageGlyphs.set([])
  glyphStore$.glyphs.set({})
})

test('new charset waits for Apply before changing text or packing', () => {
  addGlyphGroup('Symbols')
  const group = projectStore$.glyphGroups.get()[1]
  expect(group.pendingApply).toBe(true)
  expect(projectStore$.current.text.get()).toBe('A')
  expect(packStyle).not.toHaveBeenCalled()

  applyGlyphGroup('Symbols', { ...group, text: '★' })
  expect(projectStore$.current.text.get()).toBe('A★')
  expect(packStyle).toHaveBeenCalledTimes(1)
})

test('new image waits for Apply and then updates its character and offsets together', () => {
  glyphStore$.imageGlyphs.set([{ ...createImageGlyph('★'), selected: false, pendingApply: true }])
  expect(throttlePack).not.toHaveBeenCalled()
  expect(packStyle).not.toHaveBeenCalled()

  applyImageGlyphConfig(0, { letter: '★', selected: true, scale: 1, xOffset: 4, yOffset: -2, effectFlags: 0 })

  expect(glyphStore$.imageGlyphs[0].get()).toMatchObject({
    letter: '★', selected: true, pendingApply: false,
    adjustMetric: { xOffset: 4, yOffset: -2 },
  })
  expect(projectStore$.current.text.get()).toBe('A★')
  expect(packStyle).toHaveBeenCalledTimes(1)
})

test('imported image is staged without regenerating the atlas', async () => {
  const source = createCanvas(2, 2)
  jest.mocked(TrimInfo).mockImplementation(
    () =>
      ({
        canvas: source as unknown as OffscreenCanvas,
        width: 2,
        height: 2,
        trimOffsetLeft: 0,
        trimOffsetTop: 0,
      }) as unknown as jest.Mocked<TrimInfo>,
  )
  const originalImage = global.Image
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL
  global.Image = class {
    naturalWidth = 2
    naturalHeight = 2
    onload: (() => void) | null = null
    set src(_value: string) { queueMicrotask(() => this.onload?.()) }
  } as unknown as typeof Image
  URL.createObjectURL = jest.fn(() => 'blob:image')
  URL.revokeObjectURL = jest.fn()
  try {
    await addImages([{ letter: '★', fileName: 'star.png', fileType: 'image/png', buffer: new ArrayBuffer(1) }])
    expect(glyphStore$.imageGlyphs[0].get()).toMatchObject({ letter: '★', selected: false, pendingApply: true })
    expect(packStyle).not.toHaveBeenCalled()
    expect(throttlePack).not.toHaveBeenCalled()
  } finally {
    global.Image = originalImage
    URL.createObjectURL = originalCreateObjectURL
    URL.revokeObjectURL = originalRevokeObjectURL
  }
})

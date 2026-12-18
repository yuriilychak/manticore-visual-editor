import { createCanvas } from '@napi-rs/canvas'
import { expect, jest, test } from '@jest/globals'
import type { ExportProjectData } from '@snowb/export-core'

import { combineMipAtlases } from '../BitmapFontDetails/editor/file/export/combineMipAtlases'
import { createGlyphGroup } from '../BitmapFontDetails/editor/store/legend/glyphGroups'

test('combined atlas draws an image glyph from its cropped source', () => {
  const source = createCanvas(1, 1)
  source.getContext('2d').fillRect(0, 0, 1, 1)
  const createElement = jest.spyOn(document, 'createElement').mockImplementation(() => createCanvas(1, 1) as never)

  try {
    const level = {
      layout: { padding: 0, spacing: 0 },
      glyphList: [{ letter: '★', width: 1, height: 1, x: 0, y: 0, page: -1 }],
      packCanvases: [],
    } as unknown as ExportProjectData
    const result = combineMipAtlases([level], [createGlyphGroup('Latin', '★')], new Map([['★', source as unknown as HTMLCanvasElement]]))
    const pixel = (result.atlas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, 1, 1).data
    expect(pixel[3]).toBe(255)
  } finally {
    createElement.mockRestore()
  }
})

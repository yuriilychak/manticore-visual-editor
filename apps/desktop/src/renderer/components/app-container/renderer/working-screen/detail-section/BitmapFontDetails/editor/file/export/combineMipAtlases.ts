import { packAuto, type PackableRectangle } from '@snowb/atlas-core'
import type { ExportProjectData } from '@snowb/export-core'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'

interface GlyphRectangle extends PackableRectangle {
  level: number
  glyph: number
}

/** Pack the glyphs of every size level into one shared texture page. */
export function combineMipAtlases(levels: ExportProjectData[]): { levels: ExportProjectData[]; atlas: HTMLCanvasElement } {
  const rectangles: GlyphRectangle[] = []
  levels.forEach((level, levelIndex) => {
    const { padding, spacing } = level.layout
    level.glyphList.forEach((glyph, glyphIndex) => {
      if (glyph.width > 0 && glyph.height > 0) {
        rectangles.push({
          level: levelIndex,
          glyph: glyphIndex,
          x: 0,
          y: 0,
          width: glyph.width + padding * 2 + spacing,
          height: glyph.height + padding * 2 + spacing,
        })
      }
    })
  })

  const totalArea = rectangles.reduce((sum, item) => sum + item.width * item.height, 0)
  if (totalArea > MAX_ATLAS_SIZE * MAX_ATLAS_SIZE ||
      rectangles.some((item) => item.width > MAX_ATLAS_SIZE || item.height > MAX_ATLAS_SIZE)) {
    throw new Error(`All font sizes cannot fit in one ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px atlas.`)
  }

  const placed = packAuto(rectangles)
  const side = placed.length
    ? Math.max(...placed.map((item) => Math.max(item.x + item.width, item.y + item.height)))
    : 1
  const atlasSize = 2 ** Math.ceil(Math.log2(Math.max(1, side)))
  if (atlasSize > MAX_ATLAS_SIZE) {
    throw new Error(`All font sizes need a ${atlasSize} × ${atlasSize} px atlas, exceeding the ${MAX_ATLAS_SIZE} px limit.`)
  }

  const atlas = document.createElement('canvas')
  atlas.width = atlasSize
  atlas.height = atlasSize
  const context = atlas.getContext('2d')
  if (!context) throw new Error('Could not create the combined bitmap font atlas')

  const positions = new Map<string, { x: number; y: number }>()
  for (const rectangle of placed) {
    const level = levels[rectangle.level]
    const glyph = level.glyphList[rectangle.glyph]
    const source = level.packCanvases?.[glyph.page]
    if (!source) throw new Error(`Missing atlas page for glyph ${glyph.letter}`)
    const padding = level.layout.padding
    context.drawImage(
      source,
      glyph.x + padding,
      glyph.y + padding,
      glyph.width,
      glyph.height,
      rectangle.x + padding,
      rectangle.y + padding,
      glyph.width,
      glyph.height,
    )
    positions.set(`${rectangle.level}:${rectangle.glyph}`, { x: rectangle.x, y: rectangle.y })
  }

  return {
    atlas,
    levels: levels.map((level, levelIndex) => ({
      ...level,
      glyphList: level.glyphList.map((glyph, glyphIndex) => ({
        ...glyph,
        ...positions.get(`${levelIndex}:${glyphIndex}`),
        page: 0,
      })),
      layout: { ...level.layout, page: 1, packWidth: atlasSize, packHeight: atlasSize },
      ui: { width: atlasSize, height: atlasSize },
      packCanvases: [atlas],
    })),
  }
}

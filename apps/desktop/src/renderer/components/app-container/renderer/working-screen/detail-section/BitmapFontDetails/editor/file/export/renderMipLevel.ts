import type { ExportGlyphData, ExportProjectData } from '@snowb/export-core'
import { type PackableRectangle, tryPackAuto } from 'maxrects-packer/rectangles'
import { renderGlyphGroups } from 'src/store/legend/actions/packingActions'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import { getGlyphList } from 'src/store/legend/glyphStore'
import { getProjectText } from 'src/store/legend/projectStore'
import type { CanvasSource } from 'src/store/legend/types'

import { composeCanvas, type DrawCommand } from '../../utils/canvasComposition'

interface MipRectangle extends PackableRectangle {
  letter: string
}

export interface ImageMipSource {
  canvas: CanvasSource
  padding: number
}

const scaled = (value: number, scale: number): number => Math.round(value * scale * 100) / 100

export async function renderMipLevel(base: ExportProjectData, size: number, imageSources: ReadonlyMap<string, ImageMipSource> = new Map()): Promise<ExportProjectData> {
  const baseSize = base.outputFont?.size ?? base.style.font.size
  const scale = size / baseSize
  const { canvas: sourceCanvas, glyphs } = await renderGlyphGroups(scale)
  const originalGlyphs = getGlyphList(getProjectText())
  const padding = base.layout.padding
  const dimensions = new Map<string, { width: number; height: number; canvasX: number; canvasY: number; image?: CanvasSource | null; trimOffsetLeft?: number; trimOffsetTop?: number }>()

  for (const glyph of originalGlyphs) {
    if (glyph.type === 'image') {
      const image = imageSources.get(glyph.letter)
      dimensions.set(glyph.letter, {
        width: image?.canvas.width ?? Math.round(glyph.width * scale),
        height: image?.canvas.height ?? Math.round(glyph.height * scale),
        canvasX: 0,
        canvasY: 0,
        image: image?.canvas ?? glyph.source,
        trimOffsetLeft: image ? Math.round(glyph.naturalTrimOffsetLeft * glyph.scale * scale) + image.padding : scaled(glyph.trimOffsetLeft, scale),
        trimOffsetTop: image ? Math.round(glyph.naturalTrimOffsetTop * glyph.scale * scale) + image.padding : scaled(glyph.trimOffsetTop, scale),
      })
    } else {
      const rendered = glyphs.get(glyph.letter)
      dimensions.set(glyph.letter, {
        width: rendered?.width ?? 0,
        height: rendered?.height ?? 0,
        canvasX: rendered?.canvasX ?? 0,
        canvasY: rendered?.canvasY ?? 0,
      })
    }
  }

  const pending: MipRectangle[] = base.glyphList.flatMap(({ letter }) => {
    const item = dimensions.get(letter)
    return item && item.width > 0 && item.height > 0
      ? [{ letter, x: 0, y: 0, width: item.width + padding * 2, height: item.height + padding * 2 }]
      : []
  })
  const packed: Array<{ rectangles: MipRectangle[]; size: number }> = []
  let queue: MipRectangle[][] = [pending]
  while (queue.length > 0) {
    const next: MipRectangle[][] = []
    for (const group of queue) {
      if (group.length === 0) continue
      const oversized = group.find((rect) => rect.width > MAX_ATLAS_SIZE || rect.height > MAX_ATLAS_SIZE)
      if (oversized) throw new Error(`Glyph ${oversized.letter} is too large for the maximum atlas size`)
      const rectangles = await tryPackAuto(group)
      if (rectangles) {
        const side = Math.max(...rectangles.map((rect) => Math.max(rect.x + rect.width, rect.y + rect.height)))
        const pageSize = 2 ** Math.ceil(Math.log2(Math.max(1, side)))
        packed.push({ rectangles, size: pageSize })
      } else if (group.length > 1) {
        const half = Math.ceil(group.length / 2)
        next.push(group.slice(0, half), group.slice(half))
      } else {
        throw new Error(`Glyph ${group[0].letter} is too large for the maximum atlas size`)
      }
    }
    queue = next
  }
  if (packed.length === 0) packed.push({ rectangles: [], size: 1 })

  const positions = new Map<string, { x: number; y: number; page: number }>()
  const canvases = await Promise.all(packed.map(({ rectangles, size: pageSize }, page) => {
    const sources: CanvasSource[] = []
    const commands: DrawCommand[] = []
    const sourceIndex = (source: CanvasSource): number => {
      let index = sources.indexOf(source)
      if (index < 0) {
        index = sources.length
        sources.push(source)
      }
      return index
    }
    for (const rectangle of rectangles) {
      const item = dimensions.get(rectangle.letter)!
      positions.set(rectangle.letter, { x: rectangle.x, y: rectangle.y, page })
      if (item.image) {
        commands.push({ source: sourceIndex(item.image), sx: 0, sy: 0, sw: item.image.width, sh: item.image.height,
          dx: rectangle.x + padding, dy: rectangle.y + padding, dw: item.width, dh: item.height })
      } else {
        commands.push({ source: sourceIndex(sourceCanvas), sx: item.canvasX, sy: item.canvasY,
          sw: item.width, sh: item.height, dx: rectangle.x + padding, dy: rectangle.y + padding,
          dw: item.width, dh: item.height })
      }
    }
    return composeCanvas(pageSize, pageSize, sources, commands, true)
  }))

  const glyphList: ExportGlyphData[] = base.glyphList.map((glyph) => {
    const item = dimensions.get(glyph.letter)
    const rendered = glyphs.get(glyph.letter)
    const position = positions.get(glyph.letter)
    return {
      ...glyph,
      x: position?.x ?? 0,
      y: position?.y ?? 0,
      page: position?.page ?? 0,
      width: item?.width ?? 0,
      height: item?.height ?? 0,
      fontWidth: item?.image ? scaled(glyph.fontWidth, scale) : (rendered?.fontWidth ?? scaled(glyph.fontWidth, scale)),
      trimOffsetTop: item?.image ? item.trimOffsetTop ?? scaled(glyph.trimOffsetTop, scale) : (rendered?.trimOffsetTop ?? 0),
      trimOffsetLeft: item?.image ? item.trimOffsetLeft ?? scaled(glyph.trimOffsetLeft, scale) : (rendered?.trimOffsetLeft ?? 0),
      groupYOffset: scaled(glyph.groupYOffset ?? 0, scale),
      adjustMetric: {
        xAdvance: scaled(glyph.adjustMetric.xAdvance, scale),
        xOffset: scaled(glyph.adjustMetric.xOffset, scale),
        yOffset: scaled(glyph.adjustMetric.yOffset, scale),
      },
      kerning: Object.fromEntries(Object.entries(glyph.kerning).map(([letter, amount]) => [letter, scaled(amount, scale)])),
    }
  })

  return {
    ...base,
    glyphList,
    glyphFonts: base.glyphFonts?.map((font) => ({ ...font, size: scaled(font.size, scale) })),
    outputFont: { size, lineHeight: Math.max(1, Math.round((base.outputFont?.lineHeight ?? size) * scale)) },
    style: { font: {
      ...base.style.font,
      size: scaled(base.style.font.size, scale),
      top: scaled(base.style.font.top, scale),
      alphabetic: scaled(base.style.font.alphabetic, scale),
    } },
    globalAdjustMetric: {
      xAdvance: scaled(base.globalAdjustMetric.xAdvance, scale),
      xOffset: scaled(base.globalAdjustMetric.xOffset, scale),
      yOffset: scaled(base.globalAdjustMetric.yOffset, scale),
    },
    layout: { ...base.layout, page: canvases.length, packWidth: Math.max(...packed.map((page) => page.size)), packHeight: Math.max(...packed.map((page) => page.size)) },
    ui: { width: Math.max(...packed.map((page) => page.size)), height: Math.max(...packed.map((page) => page.size)) },
    packCanvases: canvases,
  }
}

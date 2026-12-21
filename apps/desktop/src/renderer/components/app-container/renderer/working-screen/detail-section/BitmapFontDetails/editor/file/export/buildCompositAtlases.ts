import { type CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core'
import { getCanvasStyle } from '@snowb/font-core'
import { type FillRenderConfig,getFontGlyphs } from '@snowb/font-renderer'
import { type PackableRectangle, tryPackAuto } from 'maxrects-packer/rectangles'
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from 'src/store/legend/glyphGroups'
import { getGlyphList } from 'src/store/legend/glyphStore'
import { createStrokeMask, IMAGE_FILL, IMAGE_INNER_SHADOW, IMAGE_SHADOW, IMAGE_STROKE, scaleImageBicubic, scaleImageEffectStyle } from 'src/store/legend/imageGlyphEffects'
import { projectStore$ } from 'src/store/legend/projectStore'
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory'
import { styleStore$ } from 'src/store/legend/stores/styleStore'
import type { CanvasSource, ImageGlyphData } from 'src/store/legend/types'

import { renderCompositMask } from './compositMaskWorkers'
import { fillOutlineInterior } from './fillOutlineInterior'

type Sprite = { canvas: CanvasSource; layer: CompositeGlyphLayer; page: number }
type Rect = PackableRectangle & { sprite: number }
type SpriteIndex = WeakMap<CanvasSource, Map<number, number>>

function findSprite(index: SpriteIndex, canvas: CanvasSource, page: number): number {
  return index.get(canvas)?.get(page) ?? -1
}

function pushSprite(sprites: Sprite[], index: SpriteIndex, sprite: Sprite): number {
  const position = sprites.length
  sprites.push(sprite)
  let pages = index.get(sprite.canvas)
  if (!pages) {
    pages = new Map()
    index.set(sprite.canvas, pages)
  }
  pages.set(sprite.page, position)
  return position
}

const white = 'rgba(255,255,255,1)'
const transparent = 'rgba(255,255,255,0)'

function maskFrom(source: CanvasSource): OffscreenCanvas {
  const canvas = new OffscreenCanvas(source.width, source.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(source, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = white
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.globalCompositeOperation = 'source-over'
  return canvas
}

function crop(source: CanvasSource, x: number, y: number, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.drawImage(source, x, y, width, height, 0, 0, width, height)
  return canvas
}

export function gradientLayer(mask: CanvasSource, fill: FillRenderConfig, index: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(mask.width, mask.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(mask, 0, 0)
  const stops = fill.gradient.palette
  const base = Math.floor((stops.length - 1) / 2)
  if (index === base) return maskFrom(mask)
  const palette = stops.map((stop, stopIndex) => ({ offset: stop.offset,
    color: (index > base ? stopIndex >= index : stopIndex <= index) ? white : transparent }))
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = getCanvasStyle(ctx, 0, 0, canvas.width, canvas.height, { ...fill, type: 1, gradient: { ...fill.gradient, palette } })
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

function queueGradientLayer(mask: CanvasSource, fill: FillRenderConfig, index: number, pending: Promise<void>[], parallel: boolean): OffscreenCanvas {
  if (!parallel) return gradientLayer(mask, fill, index)
  const canvas = new OffscreenCanvas(mask.width, mask.height)
  const base = Math.floor((fill.gradient.palette.length - 1) / 2)
  if (index === base) return maskFrom(mask)
  const gradient = { type: fill.gradient.type, angle: fill.gradient.angle, offsets: fill.gradient.palette.map((stop) => stop.offset), index, base }
  pending.push(renderCompositMask(mask, 'gradient', 0, 0, 0, gradient).then((bitmap) => {
    if (bitmap) {
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      bitmap.close()
    } else canvas.getContext('2d')!.drawImage(gradientLayer(mask, fill, index), 0, 0)
  }).catch(() => { canvas.getContext('2d')!.drawImage(gradientLayer(mask, fill, index), 0, 0) }))
  return canvas
}

function imageLayer(mask: CanvasSource, fill: FillRenderConfig, effect: 'fill' | 'stroke'): OffscreenCanvas {
  const canvas = new OffscreenCanvas(mask.width, mask.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(mask, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = getCanvasStyle(ctx, 0, 0, canvas.width, canvas.height, {
    ...fill, patternImage: fill.patternImage ?? getPatternImage(effect),
  })
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

function blurMask(mask: CanvasSource, blur: number): OffscreenCanvas {
  const radius = Math.ceil(blur * 3)
  const canvas = new OffscreenCanvas(mask.width + radius * 2, mask.height + radius * 2)
  const ctx = canvas.getContext('2d')!
  ctx.filter = `blur(${blur}px)`
  ctx.drawImage(mask, radius, radius)
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = white
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

function queueBlurMask(mask: CanvasSource, blur: number, pending: Promise<void>[], parallel: boolean): OffscreenCanvas {
  if (!parallel) return blurMask(mask, blur)
  const radius = Math.ceil(blur * 3)
  const canvas = new OffscreenCanvas(mask.width + radius * 2, mask.height + radius * 2)
  pending.push(renderCompositMask(mask, 'blur', blur).then((bitmap) => {
    if (bitmap) {
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      bitmap.close()
    } else canvas.getContext('2d')!.drawImage(blurMask(mask, blur), 0, 0)
  }).catch(() => { canvas.getContext('2d')!.drawImage(blurMask(mask, blur), 0, 0) }))
  return canvas
}

export function innerShadowMask(mask: CanvasSource, blur: number, offsetX: number, offsetY: number): OffscreenCanvas {
  const pad = Math.ceil(blur * 3 + Math.max(Math.abs(offsetX), Math.abs(offsetY)) + 1)
  const inverse = new OffscreenCanvas(mask.width + pad * 2, mask.height + pad * 2)
  const inverseCtx = inverse.getContext('2d')!
  inverseCtx.fillStyle = white
  inverseCtx.fillRect(0, 0, inverse.width, inverse.height)
  inverseCtx.globalCompositeOperation = 'destination-out'
  inverseCtx.drawImage(mask, pad, pad)
  const canvas = new OffscreenCanvas(mask.width, mask.height)
  const ctx = canvas.getContext('2d')!
  ctx.filter = blur > 0 ? `blur(${blur}px)` : 'none'
  ctx.drawImage(inverse, offsetX - pad, offsetY - pad)
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = white
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

function queueInnerShadowMask(mask: CanvasSource, blur: number, offsetX: number, offsetY: number, pending: Promise<void>[], parallel: boolean): OffscreenCanvas {
  if (!parallel) return innerShadowMask(mask, blur, offsetX, offsetY)
  const canvas = new OffscreenCanvas(mask.width, mask.height)
  pending.push(renderCompositMask(mask, 'innerShadow', blur, offsetX, offsetY).then((bitmap) => {
    if (bitmap) {
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      bitmap.close()
    } else canvas.getContext('2d')!.drawImage(innerShadowMask(mask, blur, offsetX, offsetY), 0, 0)
  }).catch(() => { canvas.getContext('2d')!.drawImage(innerShadowMask(mask, blur, offsetX, offsetY), 0, 0) }))
  return canvas
}

function addFillLayers(sprites: Sprite[], spriteIndex: SpriteIndex, mask: CanvasSource, fill: FillRenderConfig, effect: 'fill' | 'stroke', page: number, xOffset: number, yOffset: number, pending: Promise<void>[], parallel: boolean): CompositeGlyphLayer[] {
  const added: CompositeGlyphLayer[] = []
  const stops = fill.type === 1 ? fill.gradient.palette : []
  const base = Math.floor((stops.length - 1) / 2)
  const indices = fill.type === 1
    ? [base, ...stops.map((_, index) => index).filter((index) => index > base),
      ...stops.map((_, index) => index).filter((index) => index < base).reverse()]
    : [0]
  indices.forEach((index) => {
    const color = fill.type === 1 ? stops[index].color : fill.type === 2 ? undefined : fill.color
    const canvas = fill.type === 1 ? queueGradientLayer(mask, fill, index, pending, parallel) : fill.type === 2 ? imageLayer(mask, fill, effect) : mask
    let sprite = findSprite(spriteIndex, canvas, page)
    if (sprite < 0) {
      sprite = sprites.length
      pushSprite(sprites, spriteIndex, { canvas, page, layer: { effect, sprite, page, x: 0, y: 0, width: canvas.width, height: canvas.height,
        xOffset, yOffset, color, blend: 'normal' } })
    }
    added.push({ effect, sprite, page, x: 0, y: 0, width: canvas.width, height: canvas.height,
      xOffset, yOffset, color, blend: 'normal' })
  })
  return added
}

function renderTextMasks(letters: string[], config: ReturnType<typeof toGlyphRenderConfig>) {
  const fill = getFontGlyphs(letters, { ...config, fill: { ...config.fill, type: 0, color: white },
    stroke: undefined, shadow: undefined, innerShadow: undefined })
  const stroke = config.stroke ? getFontGlyphs(letters, { ...config, fill: { ...config.fill, type: 0, color: white },
    stroke: { ...config.stroke, type: 0, color: white }, shadow: undefined, innerShadow: undefined }) : null
  return { fill, stroke }
}

function extractTextMask(letter: string, rendered: ReturnType<typeof getFontGlyphs>) {
  const glyph = rendered.glyphs.get(letter)
  if (!glyph || glyph.width <= 0 || glyph.height <= 0) return null
  const canvas = crop(rendered.canvas, glyph.canvasX, glyph.canvasY, glyph.width, glyph.height)
  return { canvas, trimOffsetLeft: glyph.trimOffsetLeft, trimOffsetTop: glyph.trimOffsetTop }
}

export async function buildCompositAtlases(levels: ExportProjectData[], groups: GlyphGroup[], baseSize: number) {
  const atlasNames = getAtlasNames(groups)
  const pageByLetter = getAtlasPageByLetter(groups)
  const sprites: Sprite[] = []
  const spriteIndex: SpriteIndex = new WeakMap()
  const pendingMaskRenders: Promise<void>[] = []
  const parallel = levels.reduce((count, level) => count + level.glyphList.length, 0) >= 16
  const imageGlyphs = new Map(getGlyphList(projectStore$.current.text.get()).filter((glyph): glyph is ImageGlyphData => glyph.type === 'image').map((glyph) => [glyph.letter, glyph]))
  const glyphLayers = levels.map((level) => level.glyphList.map(() => [] as CompositeGlyphLayer[]))

  levels.forEach((level, levelIndex) => {
    const size = level.outputFont?.size ?? level.style.font.size
    const scale = size / baseSize
    const imageStyle = scaleImageEffectStyle(styleStore$.style.get(), scale)
    const textRenders = new Map<string, ReturnType<typeof renderTextMasks>>()
    level.glyphList.forEach((glyph, glyphIndex) => {
      if (!glyph.width || !glyph.height) return
      const page = pageByLetter.get(glyph.letter) ?? 0
      const group = groups.find((item) => item.text.includes(glyph.letter))
      const config = toGlyphRenderConfig(createStyleConfig(group, scale))
      const image = imageGlyphs.get(glyph.letter)
      let fillMask: CanvasSource | null = null
      let strokeMask: CanvasSource | null = null
      let fillX = 0
      let fillY = 0
      let strokeX = 0
      let strokeY = 0
      let imageLayer: CompositeGlyphLayer | null = null
      if (image?.rawSource) {
        const source = scaleImageBicubic(image.rawSource, image.scale * scale)
        fillMask = maskFrom(source)
        fillX = Math.round((glyph.width - source.width) / 2)
        fillY = Math.round((glyph.height - source.height) / 2)
        const sprite = sprites.length
        pushSprite(sprites, spriteIndex, { canvas: source, page, layer: { effect: 'image', sprite, page, x: 0, y: 0, width: source.width, height: source.height, xOffset: fillX, yOffset: fillY, blend: 'normal' } })
        imageLayer = sprites[sprite].layer
        if (image.effectFlags & IMAGE_STROKE) {
          const radius = Math.max(1, Math.ceil(imageStyle.stroke.width))
          strokeMask = maskFrom(createStrokeMask(source, radius, source.width + radius * 2, source.height + radius * 2,
            imageStyle.stroke.width, imageStyle.stroke.strokeType))
          strokeX = fillX - radius
          strokeY = fillY - radius
        }
      } else {
        const groupKey = group?.name ?? ''
        let rendered = textRenders.get(groupKey)
        if (!rendered) {
          const letters = level.glyphList.filter((candidate) => !imageGlyphs.has(candidate.letter) &&
            (groups.find((item) => item.text.includes(candidate.letter))?.name ?? '') === groupKey).map((candidate) => candidate.letter)
          rendered = renderTextMasks(letters, config)
          textRenders.set(groupKey, rendered)
        }
        const fill = extractTextMask(glyph.letter, rendered.fill)
        if (!fill) return
        fillMask = fill.canvas
        fillX = glyph.trimOffsetLeft - fill.trimOffsetLeft
        fillY = glyph.trimOffsetTop - fill.trimOffsetTop
        if (rendered.stroke) {
          const stroke = extractTextMask(glyph.letter, rendered.stroke)
          if (stroke) {
            strokeMask = stroke.canvas
            strokeX = glyph.trimOffsetLeft - stroke.trimOffsetLeft
            strokeY = glyph.trimOffsetTop - stroke.trimOffsetTop
          }
        }
      }
      if (!fillMask) return
      if (strokeMask) fillOutlineInterior(strokeMask, fillMask, fillX - strokeX, fillY - strokeY)
      const layers = glyphLayers[levelIndex][glyphIndex]
      const shadow = image ? imageStyle.shadow : config.shadow
      if (shadow && (!image || image.effectFlags & IMAGE_SHADOW)) {
        const shadowFill = imageLayer ? sprites[imageLayer.sprite].canvas : fillMask
        for (const [mask, x, y] of [[shadowFill, fillX, fillY], ...(strokeMask ? [[strokeMask, strokeX, strokeY]] : [])] as Array<[CanvasSource, number, number]>) {
          const canvas = shadow.blur > 0 ? queueBlurMask(mask, shadow.blur, pendingMaskRenders, parallel) : mask
          const radius = shadow.blur > 0 ? Math.ceil(shadow.blur * 3) : 0
          let sprite = shadow.blur > 0 ? -1 : findSprite(spriteIndex, mask, page)
          if (sprite < 0) {
            sprite = sprites.length
            pushSprite(sprites, spriteIndex, { canvas, page, layer: { effect: 'shadow', sprite, page, x: 0, y: 0,
            width: canvas.width, height: canvas.height, xOffset: x + shadow.offsetX - radius, yOffset: y + shadow.offsetY - radius, color: shadow.color } })
          }
          const sourceLayer = sprites[sprite].layer
          layers.push({ ...sourceLayer, effect: 'shadow', xOffset: x + shadow.offsetX - radius, yOffset: y + shadow.offsetY - radius, color: shadow.color, blend: 'normal' })
        }
      }
      const fill = image ? imageStyle.fill : config.fill
      const strokeStyle = image ? imageStyle.stroke : config.stroke
      const strokeLayers = strokeMask && strokeStyle && (!image || image.effectFlags & IMAGE_STROKE)
        ? addFillLayers(sprites, spriteIndex, strokeMask, strokeStyle, 'stroke', page, strokeX, strokeY, pendingMaskRenders, parallel)
        : []
      layers.push(...strokeLayers)
      if (imageLayer) layers.push(imageLayer)
      if (!image || image.effectFlags & IMAGE_FILL) {
        const fillLayers = addFillLayers(sprites, spriteIndex, fillMask, fill, 'fill', page, fillX, fillY, pendingMaskRenders, parallel)
        layers.push(...(image ? fillLayers.map((layer) => ({ ...layer, blend: 'overlay' as const })) : fillLayers))
      }
      const inner = image ? imageStyle.innerShadow : config.innerShadow
      if (inner && (!image || image.effectFlags & IMAGE_INNER_SHADOW)) {
        const canvas = queueInnerShadowMask(fillMask, inner.blur, inner.offsetX, inner.offsetY, pendingMaskRenders, parallel)
        const sprite = sprites.length
        pushSprite(sprites, spriteIndex, { canvas, page, layer: { effect: 'innerShadow', sprite, page, x: 0, y: 0, width: canvas.width, height: canvas.height,
          xOffset: fillX, yOffset: fillY, color: inner.color } })
        layers.push(sprites[sprite].layer)
      }
    })
  })

  await Promise.all(pendingMaskRenders)

  const atlases = await Promise.all(atlasNames.map(async (name, page) => {
    const rectangles: Rect[] = sprites.flatMap((sprite, index) => sprite.page === page
      ? [{ sprite: index, x: 0, y: 0, width: sprite.canvas.width + 4, height: sprite.canvas.height + 4 }]
      : [])
    const placed = rectangles.length ? await tryPackAuto(rectangles) : []
    if (!placed) throw new Error(`${name} composit layers exceed the ${MAX_ATLAS_SIZE}px atlas limit`)
    const side = Math.max(1, ...placed.map((item) => Math.max(item.x + item.width, item.y + item.height)))
    const size = 2 ** Math.ceil(Math.log2(side))
    if (size > MAX_ATLAS_SIZE) throw new Error(`${name} composit layers exceed the ${MAX_ATLAS_SIZE}px atlas limit`)
    const canvas = new OffscreenCanvas(size, size)
    const ctx = canvas.getContext('2d')!
    placed.forEach((rect) => {
      const sprite = sprites[rect.sprite]
      sprite.layer.x = rect.x + 2
      sprite.layer.y = rect.y + 2
      ctx.drawImage(sprite.canvas, rect.x + 2, rect.y + 2)
    })
    return canvas
  }))
  const largest = Math.max(...atlases.map((canvas) => canvas.width))
  glyphLayers.flat(2).forEach((layer) => {
    layer.x = sprites[layer.sprite].layer.x
    layer.y = sprites[layer.sprite].layer.y
  })
  return { atlas: atlases[0], atlases, atlasNames, levels: levels.map((level, index) => ({
    ...level,
    glyphList: level.glyphList.map((glyph, glyphIndex) => ({ ...glyph, layers: glyphLayers[index][glyphIndex] })),
    layout: { ...level.layout, page: atlases.length, packWidth: largest, packHeight: largest },
    packCanvases: atlases,
  })) }
}

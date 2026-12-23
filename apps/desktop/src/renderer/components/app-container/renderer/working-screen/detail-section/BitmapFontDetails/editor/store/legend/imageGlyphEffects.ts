import { applyInnerShadowGlyphPixels, blurGlyphPixels, createBasicGlyphBinary, getBakedGlyphPreview, getGlyphPreviewDrawList, outlineGlyphPixels, scaleImageRaster, setGlyphInnerShadow, setGlyphOutline, setGlyphShadow, setImageGlyphGradient, setImageGlyphGradientEffects, setImageGlyphOutlineShadow, setImageGlyphOutlineShadowGradient } from '@snowb/export-core/compositor-wasm'
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels'
import { getCanvasStyle } from '@snowb/font-core'
import { packTint } from 'src/file/export/packedTint'

import { renderPatternMask } from '../../utils/patternRaster'

import { getPatternImage } from './stores/styleSetterFactory'
import type { StyleData } from './stores/styleStore'
import type { CanvasSource } from './types'

export const IMAGE_FILL = 1
export const IMAGE_STROKE = 2
export const IMAGE_SHADOW = 4
export const IMAGE_INNER_SHADOW = 8

export function scaleImageEffectStyle(style: StyleData, ratio: number): StyleData {
  const scaleShadow = <T extends typeof style.shadow>(shadow: T): T => shadow.scaleWithFont
    ? { ...shadow, blur: shadow.blur * ratio, offsetX: shadow.offsetX * ratio, offsetY: shadow.offsetY * ratio }
    : shadow
  return {
    ...style,
    stroke: style.stroke.scaleWithFont
      ? { ...style.stroke, width: style.stroke.width * ratio }
      : style.stroke,
    shadow: scaleShadow(style.shadow),
    innerShadow: scaleShadow(style.innerShadow),
  }
}

function createImageCanvas(width: number, height: number): OffscreenCanvas {
  return new OffscreenCanvas(width, height)
}

async function drawGlyphPreviewLayers(binary: Uint8Array, width: number, height: number, padding: number): Promise<OffscreenCanvas> {
  const canvas = createImageCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create a glyph preview canvas')
  for (const command of await getGlyphPreviewDrawList(binary)) {
    const { pixels, width: layerWidth, height: layerHeight } = unpackGlyphPixels(command.pixels)
    const layer = createImageCanvas(layerWidth, layerHeight)
    const layerContext = layer.getContext('2d')
    if (!layerContext) throw new Error('Could not create a glyph preview layer')
    const data = layerContext.createImageData(layerWidth, layerHeight)
    data.data.set(pixels)
    layerContext.putImageData(data, 0, 0)
    if (command.kind !== 'basic') {
      layerContext.globalCompositeOperation = 'source-in'
      layerContext.fillStyle = `#${Array.from(command.color, value => value.toString(16).padStart(2, '0')).join('')}`
      layerContext.fillRect(0, 0, layerWidth, layerHeight)
    }
    context.drawImage(layer, padding + command.x, padding + command.y)
  }
  return canvas
}

export async function scaleImageBicubic(raw: CanvasSource, scale: number): Promise<CanvasSource> {
  if (scale === 1) return raw
  const sourceCtx = raw.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!sourceCtx) throw new Error('Could not read basic image pixels')
  const source = sourceCtx.getImageData(0, 0, raw.width, raw.height)
  const scaled = unpackGlyphPixels(await scaleImageRaster(packGlyphPixels({
    width: raw.width, height: raw.height, pixels: new Uint8Array(source.data)
  }), scale))
  const result = createImageCanvas(scaled.width, scaled.height)
  const resultCtx = result.getContext('2d')
  if (!resultCtx) throw new Error('Could not create scaled image canvas')
  const output = resultCtx.createImageData(scaled.width, scaled.height)
  output.data.set(scaled.pixels)
  resultCtx.putImageData(output, 0, 0)
  return result
}

async function createEffectMask(raw: CanvasSource, amount: number, effect: 'outline' | 'shadow'): Promise<OffscreenCanvas> {
  const sourceCtx = raw.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!sourceCtx) throw new Error('Could not read glyph pixels for the effect')
  const source = sourceCtx.getImageData(0, 0, raw.width, raw.height)
  const packed = await (effect === 'outline' ? outlineGlyphPixels : blurGlyphPixels)(
    packGlyphPixels({ pixels: new Uint8Array(source.data), width: raw.width, height: raw.height }),
    amount,
  )
  const result = unpackGlyphPixels(packed)
  const canvas = createImageCanvas(result.width, result.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create a glyph effect canvas')
  const image = context.createImageData(result.width, result.height)
  image.data.set(result.pixels)
  context.putImageData(image, 0, 0)
  return canvas
}

export function createStrokeMask(raw: CanvasSource, strokeWidth: number): Promise<OffscreenCanvas> {
  return createEffectMask(raw, strokeWidth, 'outline')
}

export function createShadowMask(raw: CanvasSource, blur: number): Promise<OffscreenCanvas> {
  return createEffectMask(raw, blur, 'shadow')
}

export async function renderImageGlyphEffects(raw: CanvasSource, flags: number, style: StyleData, scale = 1, patterns?: { fill: ImageBitmap | null; stroke: ImageBitmap | null }): Promise<{ canvas: CanvasSource; padding: number }> {
  const image = await scaleImageBicubic(raw, scale)
  if (flags === 0) return { canvas: image, padding: 0 }
  if (flags === IMAGE_INNER_SHADOW && image.width > 0 && image.height > 0 &&
      image.width <= 4096 && image.height <= 4096) {
    const source = image.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (source) {
      const pixels = new Uint8Array(source.getImageData(0, 0, image.width, image.height).data)
      const basic = await createBasicGlyphBinary(0, packGlyphPixels({ pixels, width: image.width, height: image.height }))
      const color = packTint(style.innerShadow.color)
      const effected = await setGlyphInnerShadow(basic, 0, {
        blur: style.innerShadow.blur,
        offsetX: style.innerShadow.offsetX,
        offsetY: style.innerShadow.offsetY,
        color: new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]),
      })
      const baked = unpackGlyphPixels((await getBakedGlyphPreview(effected)).pixels)
      const result = createImageCanvas(baked.width, baked.height)
      const context = result.getContext('2d')
      if (!context) throw new Error('Could not create an inner shadow preview canvas')
      const data = context.createImageData(baked.width, baked.height)
      data.data.set(baked.pixels)
      context.putImageData(data, 0, 0)
      return { canvas: result, padding: 0 }
    }
  }
  const strokeWidth = flags & IMAGE_STROKE ? Math.max(0, style.stroke.width) : 0
  const shadow = flags & IMAGE_SHADOW ? style.shadow : null
  const padding = Math.ceil(Math.max(strokeWidth, shadow ? Math.fround(Math.fround(Math.max(0, shadow.blur)) * 3) + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) : 0))
  const combinedFill = flags === (IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW)
  const outlineFill = flags === (IMAGE_FILL | IMAGE_STROKE)
  const shadowFill = flags === (IMAGE_FILL | IMAGE_SHADOW)
  const effectFill = combinedFill || outlineFill || shadowFill
  const fillGradient = flags & IMAGE_FILL ? style.fill.gradient : null
  if ((flags === IMAGE_FILL || effectFill) && fillGradient && style.fill.type === 1 &&
      (fillGradient.type === 0 || fillGradient.type === 1) &&
      Number.isFinite(fillGradient.angle) && fillGradient.palette.length >= 1 && fillGradient.palette.length <= 7 &&
      fillGradient.palette.every((stop, index) => Number.isFinite(stop.offset) && stop.offset >= 0 && stop.offset <= 1 &&
        (index === 0 || stop.offset > fillGradient.palette[index - 1].offset)) &&
      (!(outlineFill || combinedFill) || (style.stroke.type === 0 && Number.isFinite(strokeWidth) && strokeWidth > 0 && strokeWidth <= 1024 &&
        image.width + Math.ceil(strokeWidth) * 2 <= 4096 && image.height + Math.ceil(strokeWidth) * 2 <= 4096)) &&
      (!(shadowFill || combinedFill) || (shadow && Number.isFinite(shadow.blur) && shadow.blur >= 0 && shadow.blur <= 1024 &&
        Number.isInteger(shadow.offsetX) && Math.abs(shadow.offsetX) <= 2048 &&
        Number.isInteger(shadow.offsetY) && Math.abs(shadow.offsetY) <= 2048 &&
        image.width + Math.ceil(Math.fround(Math.fround(shadow.blur) * 3)) * 2 <= 4096 &&
        image.height + Math.ceil(Math.fround(Math.fround(shadow.blur) * 3)) * 2 <= 4096)) &&
      image.width > 0 && image.height > 0 && image.width + padding * 2 <= 4096 && image.height + padding * 2 <= 4096) {
    let colors: Uint8Array[] | null = null
    let outlineColor: number | null = null
    let shadowColor: number | null = null
    try {
      const packed = fillGradient.palette.map(stop => packTint(stop.color))
      colors = packed.map(color => new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]))
      if (outlineFill || combinedFill) outlineColor = packTint(style.stroke.color)
      if ((shadowFill || combinedFill) && shadow) shadowColor = packTint(shadow.color)
    } catch { /* Keep the canvas path for unsupported CSS colors. */ }
    const source = image.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (colors && source && (!(outlineFill || combinedFill) || outlineColor !== null) &&
        (!(shadowFill || combinedFill) || shadowColor !== null)) {
      const pixels = new Uint8Array(source.getImageData(0, 0, image.width, image.height).data)
      const basic = await createBasicGlyphBinary(0, packGlyphPixels({ pixels, width: image.width, height: image.height }))
      const gradient = { kind: fillGradient.type, angle: fillGradient.angle,
        stops: colors.map((color, index) => ({ offset: fillGradient.palette[index].offset, color })) }
      const colorBytes = (color: number): Uint8Array => new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255])
      const outline = outlineColor !== null ? { width: strokeWidth, color: colorBytes(outlineColor) } : undefined
      const shadowEffect = shadow && shadowColor !== null
        ? { blur: shadow.blur, offsetX: shadow.offsetX, offsetY: shadow.offsetY, color: colorBytes(shadowColor) } : undefined
      const effected = combinedFill && outline && shadowEffect
        ? await setImageGlyphOutlineShadowGradient(basic, 0,
          outline, shadowEffect, gradient)
        : effectFill
          ? await setImageGlyphGradientEffects(basic, 0, { outline, shadow: shadowEffect }, gradient)
        : await setImageGlyphGradient(basic, 0, gradient)
      const preview = await getBakedGlyphPreview(effected)
      const baked = unpackGlyphPixels(preview.pixels)
      const result = createImageCanvas(image.width + padding * 2, image.height + padding * 2)
      const context = result.getContext('2d')
      if (!context) throw new Error('Could not create an image gradient preview canvas')
      const data = context.createImageData(baked.width, baked.height)
      data.data.set(baked.pixels)
      context.putImageData(data, padding + preview.xOffset, padding + preview.yOffset)
      return { canvas: result, padding }
    }
  }
  const binaryShadow = shadow && Number.isFinite(shadow.blur) && shadow.blur >= 0 && shadow.blur <= 1024 &&
    Number.isFinite(shadow.offsetX) && Math.abs(shadow.offsetX) <= 2048 &&
    Number.isFinite(shadow.offsetY) && Math.abs(shadow.offsetY) <= 2048
  const binaryOutline = flags & IMAGE_STROKE && style.stroke.type === 0 &&
    Number.isFinite(strokeWidth) && strokeWidth > 0 && strokeWidth <= 1024
  const binaryEffects = flags === (flags & (IMAGE_SHADOW | IMAGE_STROKE)) &&
    (!(flags & IMAGE_SHADOW) || binaryShadow) && (!(flags & IMAGE_STROKE) || binaryOutline)
  const effectPadding = Math.max(binaryShadow ? Math.ceil(Math.fround(Math.fround(shadow.blur) * 3)) : 0,
    binaryOutline ? Math.ceil(strokeWidth) : 0)
  if (binaryEffects &&
      image.width > 0 && image.height > 0 &&
      image.width + effectPadding * 2 <= 4096 && image.height + effectPadding * 2 <= 4096 &&
      image.width + padding * 2 <= 4096 && image.height + padding * 2 <= 4096) {
    let shadowColor: number | null = null
    let outlineColor: number | null = null
    try {
      if (binaryShadow) shadowColor = packTint(shadow.color)
      if (binaryOutline) outlineColor = packTint(style.stroke.color)
    } catch { /* Keep the canvas path for unsupported CSS colors. */ }
    const source = image.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (source && (!(flags & IMAGE_SHADOW) || shadowColor !== null) && (!(flags & IMAGE_STROKE) || outlineColor !== null)) {
      const pixels = new Uint8Array(source.getImageData(0, 0, image.width, image.height).data)
      const basic = await createBasicGlyphBinary(0, packGlyphPixels({ pixels, width: image.width, height: image.height }))
      const colorBytes = (color: number): Uint8Array => new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255])
      const shadowEffect = binaryShadow && shadowColor !== null
        ? { blur: shadow.blur, offsetX: shadow.offsetX, offsetY: shadow.offsetY, color: colorBytes(shadowColor) }
        : null
      const outlineEffect = binaryOutline && outlineColor !== null
        ? { width: strokeWidth, color: colorBytes(outlineColor) }
        : null
      const effected = shadowEffect && outlineEffect
        ? await setImageGlyphOutlineShadow(basic, 0, outlineEffect, shadowEffect)
        : shadowEffect
          ? await setGlyphShadow(basic, 0, shadowEffect)
          : await setGlyphOutline(basic, 0, outlineEffect!)
      if (shadowEffect && (!Number.isInteger(shadowEffect.offsetX) || !Number.isInteger(shadowEffect.offsetY))) {
        const canvas = await drawGlyphPreviewLayers(effected, image.width + padding * 2, image.height + padding * 2, padding)
        return { canvas, padding }
      }
      const preview = await getBakedGlyphPreview(effected)
      const baked = unpackGlyphPixels(preview.pixels)
      const result = createImageCanvas(image.width + padding * 2, image.height + padding * 2)
      const resultContext = result.getContext('2d')
      if (!resultContext) throw new Error('Could not create a shadowed image glyph canvas')
      const data = resultContext.createImageData(baked.width, baked.height)
      data.data.set(baked.pixels)
      resultContext.putImageData(data, padding + preview.xOffset, padding + preview.yOffset)
      return { canvas: result, padding }
    }
  }
  const canvas = createImageCanvas(image.width + padding * 2, image.height + padding * 2)
  const ctx = canvas.getContext('2d')
  if (!ctx) return { canvas: image, padding: 0 }

  if (shadow) {
    const shadowBlur = Math.max(0, shadow.blur)
    const shadowPadding = Math.ceil(Math.fround(Math.fround(shadowBlur) * 3))
    const shadowLayer = await createShadowMask(image, shadowBlur)
    const shadowCtx = shadowLayer.getContext('2d')
    if (shadowCtx) {
      shadowCtx.globalCompositeOperation = 'source-in'
      shadowCtx.fillStyle = shadow.color
      shadowCtx.fillRect(0, 0, shadowLayer.width, shadowLayer.height)
      ctx.drawImage(shadowLayer, padding - shadowPadding + shadow.offsetX, padding - shadowPadding + shadow.offsetY)
    }
  }

  let strokeLayer: OffscreenCanvas | null = null
  if (strokeWidth > 0) {
    strokeLayer = await createStrokeMask(image, strokeWidth)
    if (style.stroke.type === 2) {
      strokeLayer = await renderPatternMask(strokeLayer, patterns?.stroke ?? getPatternImage('stroke'),
        style.stroke.patternTexture.scale, style.stroke.patternTexture.repetition)
    } else {
      const strokeCtx = strokeLayer.getContext('2d')
      if (strokeCtx) {
        strokeCtx.globalCompositeOperation = 'source-in'
        strokeCtx.fillStyle = getCanvasStyle(strokeCtx, 0, 0, strokeLayer.width, strokeLayer.height, style.stroke)
        strokeCtx.fillRect(0, 0, strokeLayer.width, strokeLayer.height)
      }
    }
  }

  if (strokeLayer) ctx.drawImage(strokeLayer, padding - Math.ceil(strokeWidth), padding - Math.ceil(strokeWidth))
  ctx.drawImage(image, padding, padding)

  if (flags & IMAGE_FILL) {
    const fill = style.fill.type === 2
      ? await renderPatternMask(image, patterns?.fill ?? getPatternImage('fill'),
          style.fill.patternTexture.scale, style.fill.patternTexture.repetition)
      : createImageCanvas(image.width, image.height)
    if (style.fill.type !== 2) {
      const fillCtx = fill.getContext('2d')
      if (fillCtx) {
        fillCtx.drawImage(image, 0, 0)
        fillCtx.globalCompositeOperation = 'source-in'
        fillCtx.fillStyle = getCanvasStyle(fillCtx, 0, 0, image.width, image.height, style.fill)
        fillCtx.fillRect(0, 0, image.width, image.height)
      }
    }
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(fill, padding, padding)
    ctx.restore()
  }

  if (flags & IMAGE_INNER_SHADOW) {
    const rgba = new Uint8Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data)
    const effected = unpackGlyphPixels(await applyInnerShadowGlyphPixels(
      packGlyphPixels({ width: canvas.width, height: canvas.height, pixels: rgba }),
      style.innerShadow.blur,
      style.innerShadow.offsetX,
      style.innerShadow.offsetY,
      packTint(style.innerShadow.color),
    ))
    const output = ctx.createImageData(canvas.width, canvas.height)
    output.data.set(effected.pixels)
    ctx.putImageData(output, 0, 0)
  }
  return { canvas, padding }
}

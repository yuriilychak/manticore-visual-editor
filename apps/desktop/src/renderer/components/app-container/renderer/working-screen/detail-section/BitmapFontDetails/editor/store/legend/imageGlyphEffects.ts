import { blurGlyphPixels, outlineGlyphPixels } from '@snowb/export-core/compositor-wasm'
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels'
import { getCanvasStyle } from '@snowb/font-core'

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

const clampByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)))

function cubicWeight(distance: number): number {
  const x = Math.abs(distance)
  if (x < 1) return 1.5 * x ** 3 - 2.5 * x ** 2 + 1
  if (x < 2) return -0.5 * x ** 3 + 2.5 * x ** 2 - 4 * x + 2
  return 0
}

function createImageCanvas(width: number, height: number): OffscreenCanvas {
  return new OffscreenCanvas(width, height)
}

export function scaleImageBicubic(raw: CanvasSource, scale: number): CanvasSource {
  if (scale === 1) return raw
  const width = Math.max(1, Math.round(raw.width * scale))
  const height = Math.max(1, Math.round(raw.height * scale))
  const result = createImageCanvas(width, height)
  const sourceCtx = raw.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  const resultCtx = result.getContext('2d')
  if (!sourceCtx || !resultCtx) return result

  const source = sourceCtx.getImageData(0, 0, raw.width, raw.height).data
  const output = resultCtx.createImageData(width, height)
  const kernelX = Math.max(1, raw.width / width)
  const kernelY = Math.max(1, raw.height / height)
  const radiusX = Math.ceil(2 * kernelX)
  const radiusY = Math.ceil(2 * kernelY)
  for (let y = 0; y < height; y++) {
    const sourceY = (y + 0.5) * raw.height / height - 0.5
    const baseY = Math.floor(sourceY)
    for (let x = 0; x < width; x++) {
      const sourceX = (x + 0.5) * raw.width / width - 0.5
      const baseX = Math.floor(sourceX)
      let alpha = 0
      let red = 0
      let green = 0
      let blue = 0
      let weightTotal = 0
      for (let dy = 1 - radiusY; dy <= radiusY; dy++) {
        const sampleY = Math.max(0, Math.min(raw.height - 1, baseY + dy))
        const weightY = cubicWeight((sourceY - (baseY + dy)) / kernelY) / kernelY
        for (let dx = 1 - radiusX; dx <= radiusX; dx++) {
          const sampleX = Math.max(0, Math.min(raw.width - 1, baseX + dx))
          const weight = weightY * cubicWeight((sourceX - (baseX + dx)) / kernelX) / kernelX
          weightTotal += weight
          const offset = (sampleY * raw.width + sampleX) * 4
          const sampleAlpha = source[offset + 3] * weight
          alpha += sampleAlpha
          red += source[offset] * sampleAlpha
          green += source[offset + 1] * sampleAlpha
          blue += source[offset + 2] * sampleAlpha
        }
      }
      const offset = (y * width + x) * 4
      output.data[offset + 3] = clampByte(alpha / weightTotal)
      if (alpha > 0) {
        output.data[offset] = clampByte(red / alpha)
        output.data[offset + 1] = clampByte(green / alpha)
        output.data[offset + 2] = clampByte(blue / alpha)
      }
    }
  }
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
  const image = scaleImageBicubic(raw, scale)
  if (flags === 0) return { canvas: image, padding: 0 }
  const strokeWidth = flags & IMAGE_STROKE ? Math.max(0, style.stroke.width) : 0
  const shadow = flags & IMAGE_SHADOW ? style.shadow : null
  const padding = Math.ceil(Math.max(strokeWidth, shadow ? Math.fround(Math.fround(Math.max(0, shadow.blur)) * 3) + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) : 0))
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
    const strokeCtx = strokeLayer.getContext('2d')
    if (strokeCtx) {
      strokeCtx.globalCompositeOperation = 'source-in'
      strokeCtx.fillStyle = getCanvasStyle(strokeCtx, 0, 0, strokeLayer.width, strokeLayer.height, style.stroke, (patterns?.stroke ?? getPatternImage('stroke')) as HTMLImageElement | null)
      strokeCtx.fillRect(0, 0, strokeLayer.width, strokeLayer.height)
    }
  }

  if (strokeLayer) ctx.drawImage(strokeLayer, padding - Math.ceil(strokeWidth), padding - Math.ceil(strokeWidth))
  ctx.drawImage(image, padding, padding)

  if (flags & IMAGE_FILL) {
    const fill = createImageCanvas(image.width, image.height)
    const fillCtx = fill.getContext('2d')
    if (fillCtx) {
      fillCtx.drawImage(image, 0, 0)
      fillCtx.globalCompositeOperation = 'source-in'
      fillCtx.fillStyle = getCanvasStyle(fillCtx, 0, 0, image.width, image.height, style.fill, (patterns?.fill ?? getPatternImage('fill')) as HTMLImageElement | null)
      fillCtx.fillRect(0, 0, image.width, image.height)
      ctx.save()
      ctx.globalCompositeOperation = 'source-over'
      ctx.drawImage(fill, padding, padding)
      ctx.restore()
    }
  }

  if (flags & IMAGE_INNER_SHADOW) applyWorkerInnerShadow(canvas, style.innerShadow)
  return { canvas, padding }
}

function applyWorkerInnerShadow(canvas: OffscreenCanvas, shadow: StyleData['innerShadow']): void {
  const { width, height } = canvas
  const mask = createImageCanvas(width, height)
  const maskCtx = mask.getContext('2d')!
  maskCtx.fillStyle = '#fff'
  maskCtx.fillRect(0, 0, width, height)
  maskCtx.globalCompositeOperation = 'destination-out'
  maskCtx.drawImage(canvas, 0, 0)
  const layer = createImageCanvas(width, height)
  const ctx = layer.getContext('2d')!
  ctx.shadowBlur = shadow.blur
  ctx.shadowColor = shadow.color
  ctx.shadowOffsetX = shadow.offsetX
  ctx.shadowOffsetY = shadow.offsetY
  ctx.drawImage(mask, 0, 0)
  ctx.shadowBlur = 0
  ctx.shadowColor = 'transparent'
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0
  ctx.globalCompositeOperation = 'destination-out'
  ctx.drawImage(mask, 0, 0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(canvas, 0, 0)
  canvas.getContext('2d')?.drawImage(layer, 0, 0)
}

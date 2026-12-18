import { getCanvasStyle } from '@snowb/font-core'
import { applyInnerShadow } from '@snowb/font-renderer'

import { getPatternImage } from './stores/styleSetterFactory'
import type { StyleData } from './stores/styleStore'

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

type ImageCanvas = HTMLCanvasElement | OffscreenCanvas

function createImageCanvas(width: number, height: number): ImageCanvas {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

export function scaleImageBicubic(raw: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  if (scale === 1) return raw
  const width = Math.max(1, Math.round(raw.width * scale))
  const height = Math.max(1, Math.round(raw.height * scale))
  const result = createImageCanvas(width, height) as HTMLCanvasElement
  const sourceCtx = raw.getContext('2d', { willReadFrequently: true })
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

function createStrokeMask(raw: HTMLCanvasElement, padding: number, width: number, height: number, strokeWidth: number, strokeType: number): HTMLCanvasElement {
  const mask = createImageCanvas(width, height) as HTMLCanvasElement
  const ctx = mask.getContext('2d', { willReadFrequently: true })
  if (!ctx) return mask
  ctx.drawImage(raw, padding, padding)
  const original = ctx.getImageData(0, 0, width, height)
  const outline = ctx.createImageData(width, height)
  const outerRadius = strokeType === 2 ? 0 : Math.max(1, Math.ceil(strokeType === 1 ? strokeWidth / 2 : strokeWidth))
  const innerRadius = strokeType === 0 ? 0 : Math.max(1, Math.ceil(strokeType === 1 ? strokeWidth / 2 : strokeWidth))
  const alphaAt = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : original.data[(y * width + x) * 4 + 3]
  const outerAlpha = new Uint8ClampedArray(width * height)
  let filteredOutline = false

  if (outerRadius > 0) {
    const shadowCanvas = createImageCanvas(width, height) as HTMLCanvasElement
    const shadowCtx = shadowCanvas.getContext('2d', { willReadFrequently: true })
    if (shadowCtx && 'filter' in shadowCtx) {
      const directions = new Set<string>()
      for (let angle = 0; angle < 360; angle += 22.5) {
        const radians = angle * Math.PI / 180
        const dx = Math.round(Math.cos(radians) * outerRadius)
        const dy = Math.round(Math.sin(radians) * outerRadius)
        if (dx === 0 && dy === 0) continue
        directions.add(`${dx},${dy}`)
      }
      for (const direction of directions) {
        const [dx, dy] = direction.split(',').map(Number)
        shadowCtx.clearRect(0, 0, width, height)
        shadowCtx.filter = `drop-shadow(${dx}px ${dy}px 0px #000)`
        shadowCtx.drawImage(raw, padding, padding)
        shadowCtx.filter = 'none'
        const pixels = shadowCtx.getImageData(0, 0, width, height).data
        for (let index = 0; index < outerAlpha.length; index++) {
          const alpha = pixels[index * 4 + 3]
          outerAlpha[index] = Math.max(outerAlpha[index], alpha)
          if (alpha > original.data[index * 4 + 3]) filteredOutline = true
        }
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const center = alphaAt(x, y)
      let outer = filteredOutline ? outerAlpha[y * width + x] : center
      let inner = center
      const radius = Math.max(filteredOutline ? 0 : outerRadius, innerRadius)
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const distance = dx * dx + dy * dy
          if (outerRadius && !filteredOutline && distance <= outerRadius * outerRadius) outer = Math.max(outer, alphaAt(x + dx, y + dy))
          if (innerRadius && distance <= innerRadius * innerRadius) inner = Math.min(inner, alphaAt(x + dx, y + dy))
        }
      }
      outline.data[(y * width + x) * 4 + 3] = Math.max(outer - center, center - inner)
    }
  }
  ctx.clearRect(0, 0, width, height)
  ctx.putImageData(outline, 0, 0)
  return mask
}

export function renderImageGlyphEffects(raw: HTMLCanvasElement, flags: number, style: StyleData, scale = 1, patterns?: { fill: ImageBitmap | null; stroke: ImageBitmap | null }): { canvas: HTMLCanvasElement; padding: number } {
  const image = scaleImageBicubic(raw, scale)
  if (flags === 0) return { canvas: image, padding: 0 }
  const strokeWidth = flags & IMAGE_STROKE ? Math.max(0, style.stroke.width) : 0
  const shadow = flags & IMAGE_SHADOW ? style.shadow : null
  const padding = Math.ceil(Math.max(strokeWidth, shadow ? shadow.blur * 2 + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) : 0))
  const canvas = createImageCanvas(image.width + padding * 2, image.height + padding * 2) as HTMLCanvasElement
  const ctx = canvas.getContext('2d')
  if (!ctx) return { canvas: image, padding: 0 }

  if (shadow) {
    ctx.save()
    ctx.shadowColor = shadow.color
    ctx.shadowBlur = shadow.blur
    ctx.shadowOffsetX = shadow.offsetX
    ctx.shadowOffsetY = shadow.offsetY
    ctx.drawImage(image, padding, padding)
    ctx.restore()
    ctx.clearRect(padding, padding, image.width, image.height)
  }

  let strokeLayer: HTMLCanvasElement | null = null
  if (strokeWidth > 0) {
    strokeLayer = createStrokeMask(image, padding, canvas.width, canvas.height, strokeWidth, style.stroke.strokeType)
    const strokeCtx = strokeLayer.getContext('2d')
    if (strokeCtx) {
      strokeCtx.globalCompositeOperation = 'source-in'
      strokeCtx.fillStyle = getCanvasStyle(strokeCtx, 0, 0, strokeLayer.width, strokeLayer.height, style.stroke, (patterns?.stroke ?? getPatternImage('stroke')) as HTMLImageElement | null)
      strokeCtx.fillRect(0, 0, strokeLayer.width, strokeLayer.height)
    }
  }

  if (strokeLayer && style.stroke.strokeType === 0) ctx.drawImage(strokeLayer, 0, 0)
  ctx.drawImage(image, padding, padding)

  if (flags & IMAGE_FILL) {
    const fill = createImageCanvas(image.width, image.height) as HTMLCanvasElement
    const fillCtx = fill.getContext('2d')
    if (fillCtx) {
      fillCtx.drawImage(image, 0, 0)
      fillCtx.globalCompositeOperation = 'source-in'
      fillCtx.fillStyle = getCanvasStyle(fillCtx, 0, 0, image.width, image.height, style.fill, (patterns?.fill ?? getPatternImage('fill')) as HTMLImageElement | null)
      fillCtx.fillRect(0, 0, image.width, image.height)
      ctx.save()
      ctx.globalCompositeOperation = 'overlay'
      ctx.drawImage(fill, padding, padding)
      ctx.restore()
    }
  }

  if (strokeLayer && style.stroke.strokeType !== 0) ctx.drawImage(strokeLayer, 0, 0)

  if (flags & IMAGE_INNER_SHADOW) {
    if (typeof document === 'undefined') applyWorkerInnerShadow(canvas, style.innerShadow)
    else applyInnerShadow(canvas, style.innerShadow)
  }
  return { canvas, padding }
}

function applyWorkerInnerShadow(canvas: HTMLCanvasElement, shadow: StyleData['innerShadow']): void {
  const { width, height } = canvas
  const mask = createImageCanvas(width, height) as HTMLCanvasElement
  const maskCtx = mask.getContext('2d')!
  maskCtx.fillStyle = '#fff'
  maskCtx.fillRect(0, 0, width, height)
  maskCtx.globalCompositeOperation = 'destination-out'
  maskCtx.drawImage(canvas, 0, 0)
  const layer = createImageCanvas(width, height) as HTMLCanvasElement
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

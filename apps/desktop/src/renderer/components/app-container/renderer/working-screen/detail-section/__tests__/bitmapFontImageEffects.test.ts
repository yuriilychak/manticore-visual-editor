import { createCanvas } from '@napi-rs/canvas'

import { IMAGE_FILL, IMAGE_SHADOW, IMAGE_STROKE, renderImageGlyphEffects, scaleImageBicubic, scaleImageEffectStyle } from '../BitmapFontDetails/editor/store/legend/imageGlyphEffects'
import type { StyleData } from '../BitmapFontDetails/editor/store/legend/stores/styleStore'

jest.mock('@snowb/font-core', () => ({ getCanvasStyle: (_ctx: unknown, _x: number, _y: number, _w: number, _h: number, config: { color: string }) => config.color }))
jest.mock('@snowb/export-core/compositor-wasm', () => {
  const unpackGlyphPixels = (packed: Uint8Array) => ({
    width: packed[0] | packed[1] << 8,
    height: packed[2] | packed[3] << 8,
    pixels: packed.subarray(4),
  })
  const packGlyphPixels = (source: { pixels: Uint8Array; width: number; height: number }) => {
    const packed = new Uint8Array(source.pixels.length + 4)
    packed.set([source.width & 255, source.width >> 8, source.height & 255, source.height >> 8])
    packed.set(source.pixels, 4)
    return packed
  }
  return {
  blurGlyphPixels: async (packed: Uint8Array, blur: number) => {
    const source = unpackGlyphPixels(packed)
    const padding = Math.ceil(blur * 3)
    const width = source.width + padding * 2
    const height = source.height + padding * 2
    const pixels = new Uint8Array(width * height * 4)
    for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
      pixels[((y + padding) * width + x + padding) * 4 + 3] = source.pixels[(y * source.width + x) * 4 + 3]
    }
    return packGlyphPixels({ pixels, width, height })
  },
  outlineGlyphPixels: async (packed: Uint8Array, outlineWidth: number) => {
    const source = unpackGlyphPixels(packed)
    const padding = Math.ceil(outlineWidth)
    const width = source.width + padding * 2
    const height = source.height + padding * 2
    const pixels = new Uint8Array(width * height * 4)
    for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
      const alpha = source.pixels[(y * source.width + x) * 4 + 3]
      if (!alpha) continue
      for (let dy = -padding; dy <= padding; dy++) for (let dx = -padding; dx <= padding; dx++) {
        const index = ((y + padding + dy) * width + x + padding + dx) * 4 + 3
        pixels[index] = Math.max(pixels[index], alpha)
      }
    }
    return packGlyphPixels({ pixels, width, height })
  }
  }
})
jest.mock('../BitmapFontDetails/editor/store/legend/stores/styleSetterFactory', () => ({ getPatternImage: () => null }))

test('image fill overlays its colors and stroke expands the drawable source', async () => {
  const originalCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas')
  class MockOffscreenCanvas {
    constructor(width: number, height: number) {
      return createCanvas(width, height)
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: MockOffscreenCanvas })
  try {
    const raw = createCanvas(3, 3)
    const rawCtx = raw.getContext('2d')
    rawCtx.fillStyle = '#808080'
    rawCtx.fillRect(1, 1, 1, 1)
    const style = {
      fill: { type: 0, color: '#ff0000' },
      stroke: { type: 0, color: '#00ff00', width: 1, strokeType: 0 },
      shadow: { blur: 1, offsetX: 0, offsetY: 0, scaleWithFont: false },
      innerShadow: { blur: 1, offsetX: 0, offsetY: 0, scaleWithFont: false },
    } as StyleData

    const { canvas, padding } = await renderImageGlyphEffects(raw as unknown as HTMLCanvasElement, IMAGE_FILL | IMAGE_STROKE, style)
    const ctx = canvas.getContext('2d')!
    const center = ctx.getImageData(1 + padding, 1 + padding, 1, 1).data
    const outline = ctx.getImageData(padding, 1 + padding, 1, 1).data

    expect(padding).toBe(1)
    expect(canvas.width).toBe(5)
    expect(center[3]).toBe(255)
    expect(center[0]).toBeGreaterThan(center[1])
    expect(outline[1]).toBeGreaterThan(outline[0])

    const scaled = await renderImageGlyphEffects(raw as unknown as HTMLCanvasElement, IMAGE_STROKE, style, 2)
    expect(scaled.canvas.width).toBe(8)
    expect(scaled.padding).toBe(1)
    expect(scaled.canvas.getContext('2d')!.getImageData(3, 3, 1, 1).data[3]).toBeGreaterThan(0)

    const shadowStyle = { ...style, shadow: { ...style.shadow, color: '#0000ff', blur: 0, offsetX: 1 } }
    const shadowed = await renderImageGlyphEffects(raw as unknown as HTMLCanvasElement, IMAGE_SHADOW, shadowStyle)
    const shadowPixel = shadowed.canvas.getContext('2d')!.getImageData(1 + shadowed.padding + 1, 1 + shadowed.padding, 1, 1).data
    expect(shadowPixel[2]).toBeGreaterThan(200)

    const transparentEdge = createCanvas(2, 1)
    const edgeCtx = transparentEdge.getContext('2d')
    edgeCtx.fillStyle = '#ff0000'
    edgeCtx.fillRect(0, 0, 1, 1)
    const smooth = scaleImageBicubic(transparentEdge as unknown as HTMLCanvasElement, 4)
    const edge = smooth.getContext('2d')!.getImageData(3, 0, 1, 1).data
    expect(edge[3]).toBeGreaterThan(0)
    expect(edge[3]).toBeLessThan(255)
    expect(edge[0]).toBe(255)
    expect(edge[2]).toBe(0)

    const smallDetail = createCanvas(8, 8)
    const detailCtx = smallDetail.getContext('2d')
    detailCtx.fillStyle = '#ff0000'
    detailCtx.fillRect(0, 0, 1, 1)
    const reduced = scaleImageBicubic(smallDetail as unknown as HTMLCanvasElement, 0.125)
    expect(reduced.getContext('2d')!.getImageData(0, 0, 1, 1).data[3]).toBeGreaterThan(0)

    const fixedStroke = { ...style, stroke: { ...style.stroke, width: 4, scaleWithFont: false } }
    const proportionalStroke = { ...fixedStroke, stroke: { ...fixedStroke.stroke, scaleWithFont: true } }
    const fixed = await renderImageGlyphEffects(raw as unknown as HTMLCanvasElement, IMAGE_STROKE, scaleImageEffectStyle(fixedStroke, 0.5), 0.5)
    const proportional = await renderImageGlyphEffects(raw as unknown as HTMLCanvasElement, IMAGE_STROKE, scaleImageEffectStyle(proportionalStroke, 0.5), 0.5)
    expect(fixed.canvas.width).toBe(10)
    expect(proportional.canvas.width).toBe(6)
  } finally {
    if (originalCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalCanvas)
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas')
  }
})

test('stroke width follows the scale-with-font setting at smaller sizes', () => {
  const style = {
    stroke: { width: 6, scaleWithFont: false },
    shadow: { blur: 4, offsetX: 2, offsetY: 2, scaleWithFont: false },
    innerShadow: { blur: 4, offsetX: 2, offsetY: 2, scaleWithFont: false },
  } as StyleData
  expect(scaleImageEffectStyle(style, 0.5).stroke.width).toBe(6)
  expect(scaleImageEffectStyle({ ...style, stroke: { ...style.stroke, scaleWithFont: true } }, 0.5).stroke.width).toBe(3)
  expect(scaleImageEffectStyle({ ...style, shadow: { ...style.shadow, scaleWithFont: true } }, 0.5).shadow.blur).toBe(2)
})

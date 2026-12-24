import ImageGlyphWorker from '../../workers/ImageGlyph.worker?worker'

import { IMAGE_FILL, IMAGE_INNER_SHADOW, IMAGE_SHADOW, IMAGE_STROKE } from './imageGlyphEffects'
import { getPatternImage } from './stores/styleSetterFactory'
import type { StyleData } from './stores/styleStore'
import type { CanvasSource } from './types'

interface RenderedImage {
  canvas: OffscreenCanvas
  padding: number
  binary?: Uint8Array
}

const sourceIds = new WeakMap<CanvasSource, number>()
let nextSourceId = 0
let nextRequestId = 0
let worker: Worker | null = null
const pending = new Map<number, { resolve: (value: RenderedImage) => void; reject: (reason: Error) => void }>()
const cache = new Map<string, Promise<RenderedImage>>()
const cacheWeights = new Map<string, number>()
const MAX_CACHE_PIXELS = 16 * 1024 * 1024
let cachedPixels = 0

function getWorker(): Worker {
  if (worker) return worker
  worker = new ImageGlyphWorker()
  worker.onmessage = ({ data }: MessageEvent<{ id: number; bitmap?: ImageBitmap; padding?: number; binary?: Uint8Array; error?: string }>) => {
    const request = pending.get(data.id)
    if (!request) {
      data.bitmap?.close()
      return
    }
    pending.delete(data.id)
    if (data.error || !data.bitmap) {
      request.reject(new Error(data.error ?? 'Image glyph worker returned no bitmap'))
      return
    }
    const canvas = new OffscreenCanvas(data.bitmap.width, data.bitmap.height)
    canvas.getContext('2d')?.drawImage(data.bitmap, 0, 0)
    data.bitmap.close()
    request.resolve({ canvas, padding: data.padding ?? 0, binary: data.binary })
  }
  worker.onerror = (event) => {
    for (const request of pending.values()) request.reject(new Error(event.message))
    pending.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

function render(raw: CanvasSource, flags: number, style: StyleData, scale: number): Promise<RenderedImage> {
  return new Promise((resolve, reject) => {
    const id = ++nextRequestId
    pending.set(id, { resolve, reject })
    void Promise.all([
      createImageBitmap(raw),
      flags & IMAGE_FILL && style.fill.type === 2 && getPatternImage('fill')
        ? createImageBitmap(getPatternImage('fill')!) : Promise.resolve(null),
      flags & IMAGE_STROKE && style.stroke.type === 2 && getPatternImage('stroke')
        ? createImageBitmap(getPatternImage('stroke')!) : Promise.resolve(null),
    ]).then(([source, fillPattern, strokePattern]) => {
      const transfer: Transferable[] = [source]
      if (fillPattern) transfer.push(fillPattern)
      if (strokePattern) transfer.push(strokePattern)
      getWorker().postMessage({
        id,
        source,
        flags,
        scale,
        style: { fill: style.fill, stroke: style.stroke, shadow: style.shadow, innerShadow: style.innerShadow },
        fillPattern,
        strokePattern,
      }, transfer)
    }).catch((reason: unknown) => {
      pending.delete(id)
      reject(reason instanceof Error ? reason : new Error(String(reason)))
    })
  })
}

export function renderImageGlyphEffectsAsync(raw: CanvasSource, flags: number, style: StyleData, scale = 1): Promise<RenderedImage> {
  let sourceId = sourceIds.get(raw)
  if (!sourceId) {
    sourceId = ++nextSourceId
    sourceIds.set(raw, sourceId)
  }
  const key = JSON.stringify([sourceId, raw.width, raw.height, flags, scale,
    flags & IMAGE_FILL ? style.fill : null,
    flags & IMAGE_STROKE ? style.stroke : null,
    flags & IMAGE_SHADOW ? style.shadow : null,
    flags & IMAGE_INNER_SHADOW ? style.innerShadow : null,
    flags & IMAGE_FILL && style.fill.type === 2 ? getPatternImage('fill')?.src : null,
    flags & IMAGE_STROKE && style.stroke.type === 2 ? getPatternImage('stroke')?.src : null])
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const task = render(raw, flags, style, scale).then((result) => {
    if (cache.get(key) === task && result.binary) {
      const weight = cacheWeights.get(key) ?? 0
      const binaryPixels = Math.ceil(result.binary.byteLength / 4)
      cacheWeights.set(key, weight + binaryPixels)
      cachedPixels += binaryPixels
      while (cachedPixels > MAX_CACHE_PIXELS) {
        const oldest = cache.keys().next().value!
        cache.delete(oldest)
        cachedPixels -= cacheWeights.get(oldest) ?? 0
        cacheWeights.delete(oldest)
      }
    }
    return result
  }).catch((error: unknown) => {
    if (cache.get(key) === task) {
      cache.delete(key)
      cachedPixels -= cacheWeights.get(key) ?? 0
      cacheWeights.delete(key)
    }
    throw error
  })
  const estimatedPadding = Math.ceil(Math.max(flags & IMAGE_STROKE ? style.stroke.width : 0,
    flags & IMAGE_SHADOW ? Math.fround(Math.fround(Math.max(0, style.shadow.blur)) * 3) + Math.max(Math.abs(style.shadow.offsetX), Math.abs(style.shadow.offsetY)) : 0))
  const pixels = (Math.max(1, Math.round(raw.width * scale)) + estimatedPadding * 2) *
    (Math.max(1, Math.round(raw.height * scale)) + estimatedPadding * 2)
  if (pixels <= MAX_CACHE_PIXELS) {
    cache.set(key, task)
    cacheWeights.set(key, pixels)
    cachedPixels += pixels
    while (cachedPixels > MAX_CACHE_PIXELS) {
      const oldest = cache.keys().next().value!
      cache.delete(oldest)
      cachedPixels -= cacheWeights.get(oldest) ?? 0
      cacheWeights.delete(oldest)
    }
  }
  return task
}

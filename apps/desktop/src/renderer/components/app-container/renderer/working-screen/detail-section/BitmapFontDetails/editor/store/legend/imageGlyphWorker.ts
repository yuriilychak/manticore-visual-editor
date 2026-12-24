import ImageGlyphWorker from '../../workers/ImageGlyph.worker?worker'

import { IMAGE_FILL, IMAGE_STROKE } from './imageGlyphEffects'
import { getPatternImage } from './stores/styleSetterFactory'
import type { StyleData } from './stores/styleStore'
import type { CanvasSource } from './types'

export interface RenderedImage {
  canvas: OffscreenCanvas
  padding: number
  binary?: Uint8Array
}

let nextRequestId = 0
let worker: Worker | null = null
const pending = new Map<number, { resolve: (value: RenderedImage) => void; reject: (reason: Error) => void }>()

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

export function renderImageGlyphInWorker(raw: CanvasSource, flags: number, style: StyleData, scale: number): Promise<RenderedImage> {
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

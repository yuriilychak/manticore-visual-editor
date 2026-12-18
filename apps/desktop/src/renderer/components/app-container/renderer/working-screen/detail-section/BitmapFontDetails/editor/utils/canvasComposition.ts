import type { DrawCommand } from '../workers/CanvasComposition.worker'
import CanvasCompositionWorker from '../workers/CanvasComposition.worker?worker'

export type { DrawCommand }

let worker: Worker | null = null
let nextId = 0
const pending = new Map<number, { resolve: (canvas: HTMLCanvasElement) => void; reject: (error: Error) => void }>()
const canvasIds = new WeakMap<HTMLCanvasElement, number>()
let nextCanvasId = 0
const cache = new Map<string, Promise<HTMLCanvasElement>>()
const MAX_CACHE_PIXELS = 16 * 1024 * 1024
const cacheWeights = new Map<string, number>()
let cachedPixels = 0

function getWorker(): Worker {
  if (worker) return worker
  worker = new CanvasCompositionWorker()
  worker.onmessage = ({ data }: MessageEvent<{ id: number; bitmap?: ImageBitmap; error?: string }>) => {
    const request = pending.get(data.id)
    if (!request) {
      data.bitmap?.close()
      return
    }
    pending.delete(data.id)
    if (data.error || !data.bitmap) {
      request.reject(new Error(data.error ?? 'Canvas composition worker returned no bitmap'))
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = data.bitmap.width
    canvas.height = data.bitmap.height
    canvas.getContext('2d')?.drawImage(data.bitmap, 0, 0)
    data.bitmap.close()
    request.resolve(canvas)
  }
  worker.onerror = (event) => {
    for (const request of pending.values()) request.reject(new Error(event.message))
    pending.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

export function composeCanvas(width: number, height: number, sources: HTMLCanvasElement[], commands: DrawCommand[], useCache = false): Promise<HTMLCanvasElement> {
  const key = useCache ? JSON.stringify([width, height, sources.map((source) => {
    let id = canvasIds.get(source)
    if (!id) {
      id = ++nextCanvasId
      canvasIds.set(source, id)
    }
    return [id, source.width, source.height]
  }), commands]) : ''
  if (useCache) {
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit
    }
  }
  const task = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    void Promise.all(sources.map((source) => createImageBitmap(source))).then((bitmaps) => {
      getWorker().postMessage({ id, width, height, sources: bitmaps, commands }, bitmaps)
    }).catch((reason: unknown) => {
      pending.delete(id)
      reject(reason instanceof Error ? reason : new Error(String(reason)))
    })
  }).catch((error: unknown) => {
    if (useCache && cache.get(key) === task) {
      cache.delete(key)
      cachedPixels -= cacheWeights.get(key) ?? 0
      cacheWeights.delete(key)
    }
    throw error
  })
  const pixels = width * height
  if (useCache && pixels <= MAX_CACHE_PIXELS) {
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

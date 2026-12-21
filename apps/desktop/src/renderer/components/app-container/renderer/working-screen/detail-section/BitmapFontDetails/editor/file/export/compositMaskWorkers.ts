import type { CanvasSource } from 'src/store/legend/types'

type Kind = 'blur' | 'innerShadow' | 'gradient'
type GradientJob = { type: number; angle: number; offsets: number[]; index: number; base: number }
type Job = {
  source: CanvasSource
  kind: Kind
  blur: number
  offsetX: number
  offsetY: number
  gradient?: GradientJob
  resolve: (bitmap: ImageBitmap) => void
  reject: (error: Error) => void
}
type Slot = { worker: Worker; busy: boolean; job: Job | null }

const queue: Job[] = []
let slots: Slot[] | null = null
let unavailable = false
let nextId = 0
let poolPromise: Promise<boolean> | null = null

function failPool(error: Error): void {
  unavailable = true
  for (const slot of slots ?? []) {
    slot.job?.reject(error)
    slot.job = null
    slot.worker.terminate()
  }
  slots = null
  while (queue.length) queue.shift()!.reject(error)
}

function drain(): void {
  for (const slot of slots ?? []) {
    if (slot.busy || !queue.length) continue
    const job = queue.shift()!
    slot.busy = true
    slot.job = job
    void createImageBitmap(job.source).then((source) => {
      if (unavailable || slot.job !== job) {
        source.close()
        return
      }
      try {
        slot.worker.postMessage({ id: ++nextId, source, kind: job.kind, blur: job.blur, offsetX: job.offsetX, offsetY: job.offsetY, gradient: job.gradient }, [source])
      } catch (error) {
        source.close()
        failPool(error instanceof Error ? error : new Error(String(error)))
      }
    }).catch((error: unknown) => {
      failPool(error instanceof Error ? error : new Error(String(error)))
    })
  }
}

async function startPool(): Promise<boolean> {
  if (unavailable || typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') return false
  if (slots) return true
  const created: Slot[] = []
  try {
    const { default: CompositMaskWorker } = await import('../../workers/CompositMask.worker?worker')
    const count = Math.min(Math.max(1, (navigator.hardwareConcurrency || 4) - 1), 4)
    for (let index = 0; index < count; index++) {
      const worker = new CompositMaskWorker()
      const slot: Slot = { worker, busy: false, job: null }
      worker.onmessage = ({ data }: MessageEvent<{ bitmap?: ImageBitmap; error?: string }>) => {
        const job = slot.job
        slot.job = null
        slot.busy = false
        if (!job) data.bitmap?.close()
        else if (data.error || !data.bitmap) job.reject(new Error(data.error ?? 'Composite mask worker returned no bitmap'))
        else job.resolve(data.bitmap)
        drain()
      }
      worker.onerror = (event) => failPool(new Error(event.message || 'Composite mask worker failed'))
      created.push(slot)
    }
    slots = created
    return true
  } catch {
    created.forEach((slot) => slot.worker.terminate())
    unavailable = true
    return false
  }
}

function ensurePool(): Promise<boolean> {
  poolPromise ??= startPool()
  return poolPromise
}

export async function renderCompositMask(source: CanvasSource, kind: Kind, blur: number, offsetX = 0, offsetY = 0, gradient?: GradientJob): Promise<ImageBitmap | null> {
  if (unavailable || !await ensurePool() || unavailable) return null
  return new Promise<ImageBitmap>((resolve, reject) => {
    queue.push({ source, kind, blur, offsetX, offsetY, gradient, resolve, reject })
    drain()
  })
}

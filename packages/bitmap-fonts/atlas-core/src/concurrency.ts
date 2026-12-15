/** A small reusable semaphore for worker and async task scheduling. */
export class Semaphore {
  private queue: Array<() => void> = []
  private currentCount: number

  constructor(private readonly maxCount: number) {
    this.currentCount = maxCount
  }

  async acquire(): Promise<void> {
    if (this.currentCount > 0) {
      this.currentCount--
      return
    }
    return new Promise((resolve) => this.queue.push(resolve))
  }

  release(): void {
    const next = this.queue.shift()
    if (next) next()
    else if (this.currentCount < this.maxCount) this.currentCount++
  }

  get available(): number {
    return this.currentCount
  }

  get waiting(): number {
    return this.queue.length
  }

  /** Release waiting callers so they can observe their cancellation signal. */
  reset(): void {
    const pending = this.queue
    this.queue = []
    this.currentCount = this.maxCount
    pending.forEach((resolve) => resolve())
  }
}

/** Normalizes the cancellation errors emitted by packing operations. */
export function isPackingCancelled(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true
  return error instanceof Error && error.message === 'Packing cancelled'
}

/**
 * Packing engine - Core logic responsible for glyph packing
 *
 * Uses Web Workers for automatic glyph packing.
 */
import { type PackedGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { type PackingProgressCallback, type PackingResult as AtlasPackingResult } from 'maxrects-packer/rectangles';
import { autoPackerWorkerPool } from 'src/utils/AutoPackerWorkerPool';

import type { CanvasSource } from '../store/legend/types';
import { rasterizePreviewSources } from '../workers/previewAtlas';
import { decodePreviewPlacements, type GlyphDraw } from '../workers/previewAtlasBinary';

/** A small semaphore for scheduling packing workers. */
class Semaphore {
  private queue: Array<() => void> = [];
  private currentCount: number;

  constructor(private readonly maxCount: number) {
    this.currentCount = maxCount;
  }

  async acquire(): Promise<void> {
    if (this.currentCount > 0) {
      this.currentCount--;
      return;
    }
    return new Promise((resolve) => this.queue.push(resolve));
  }

  release(): void {
    const next = this.queue.shift();
    if (next) next();
    else if (this.currentCount < this.maxCount) this.currentCount++;
  }

  get available(): number {
    return this.currentCount;
  }

  get waiting(): number {
    return this.queue.length;
  }

  /** Release waiting callers so they can observe their cancellation signal. */
  reset(): void {
    const pending = this.queue;
    this.queue = [];
    this.currentCount = this.maxCount;
    pending.forEach((resolve) => resolve());
  }
}

/** Normalize cancellation errors emitted by packing operations. */
export function isPackingCancelled(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof Error && error.message === 'Packing cancelled';
}

// ============================================================================
// Type Definitions
// ============================================================================

export type GlyphType = 'text' | 'image';

export interface TextRectangle {
  width: number;
  height: number;
  x: number;
  y: number;
  letter: string;
  type: GlyphType;
}

export type { PackingProgressCallback };
export type PackingResult = AtlasPackingResult<TextRectangle>;
export type PreviewPackingResult = PackingResult & { pixels?: Uint8Array; pixelSide?: number };
export interface PreviewPageInput {
  sources: CanvasSource[];
  draws: Array<GlyphDraw | null>;
  padding: number;
}

interface PackingTask {
  id: string;
  pageIndex: number;
  startTime: number;
  worker: Worker;
  cleanup: () => void;
  reject?: (reason: Error) => void;
}

export interface PackingEngineConfig {
  maxConcurrentWorkers?: number;
  enableSentry?: boolean;
}

interface PackingStats {
  totalPages: number;
  successfulPages: number;
  failedPages: number;
  totalGlyphs: number;
  packedGlyphs: number;
  duration: number;
}

// ============================================================================
// PackingEngine
// ============================================================================

export class PackingEngine {
  private config: Required<PackingEngineConfig>;
  private currentPackingId: string | null = null;
  private packingTasks = new Map<string, PackingTask>();
  private activeWorkers = new Set<Worker>();
  private abortController: AbortController | null = null;
  private workerSemaphore: Semaphore;
  private _isPacking = false;

  stats: PackingStats = {
    totalPages: 0,
    successfulPages: 0,
    failedPages: 0,
    totalGlyphs: 0,
    packedGlyphs: 0,
    duration: 0
  };

  constructor(config: PackingEngineConfig = {}) {
    this.config = {
      maxConcurrentWorkers: config.maxConcurrentWorkers ?? Math.min(navigator.hardwareConcurrency || 4, 8),
      enableSentry: config.enableSentry ?? true
    };

    this.workerSemaphore = new Semaphore(this.config.maxConcurrentWorkers);
  }

  get isPacking(): boolean {
    return this._isPacking;
  }

  /**
   * Start packing
   */
  async startPacking(
    pageGroups: TextRectangle[][],
    onProgress?: PackingProgressCallback,
    previewPages?: PreviewPageInput[]
  ): Promise<PreviewPackingResult[]> {
    this.cancelPacking();

    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    this.currentPackingId = `pack-${Date.now()}`;
    const localPackingId = this.currentPackingId;
    this._isPacking = true;

    this.stats = {
      totalPages: pageGroups.length,
      successfulPages: 0,
      failedPages: 0,
      totalGlyphs: pageGroups.reduce((sum, page) => sum + page.length, 0),
      packedGlyphs: 0,
      duration: 0
    };

    const startTime = Date.now();

    try {
      console.log('[Packing] Mode: Auto');

      if (signal.aborted) {
        throw new Error('Packing cancelled');
      }

      const results = await this.autoPackPages(pageGroups, onProgress, signal, previewPages);

      this.stats.duration = Date.now() - startTime;
      this.stats.successfulPages = results.filter((r) => r.rectangles.length > 0).length;
      this.stats.failedPages = this.stats.totalPages - this.stats.successfulPages;
      this.stats.packedGlyphs = results.reduce((sum, r) => sum + r.rectangles.length, 0);

      if (this.stats.failedPages > 0) {
        console.log(
          `[Packing] Completed with ${this.stats.failedPages} failed page(s) out of ${this.stats.totalPages}`
        );
      }

      return results;
    } catch (error) {
      this.cancelPacking();
      this.handleError(error as Error, 'startPacking');
      throw error;
    } finally {
      if (this.currentPackingId === localPackingId) {
        this._isPacking = false;
        this.currentPackingId = null;
      }
    }
  }

  /**
   * Cancel current packing task
   */
  cancelPacking(): void {
    if (!this.currentPackingId && !this.abortController) {
      return;
    }

    console.log(`[Packing] Canceling packing task: ${this.currentPackingId || 'active'}`);

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    const cancelError = new Error('Packing cancelled');

    this.packingTasks.forEach((task) => {
      try {
        task.reject?.(cancelError);
      } catch (error) {
        console.error(`Failed to reject task ${task.id}:`, error);
      }
    });

    this.packingTasks.clear();
    this.activeWorkers.clear();
    this.currentPackingId = null;
    this._isPacking = false;

    // reset() handles worker termination and semaphore reset atomically
    autoPackerWorkerPool.reset();
    this.workerSemaphore.reset();
  }

  /**
   * Auto packing mode
   */
  private async autoPackPages(
    pageGroups: TextRectangle[][],
    onProgress?: PackingProgressCallback,
    signal?: AbortSignal,
    previewPages?: PreviewPageInput[]
  ): Promise<PreviewPackingResult[]> {
    const results: PreviewPackingResult[] = [];
    const packingId = this.currentPackingId!;
    let completedPages = 0;

    const batchSize = pageGroups.length === 1 ? 1 : 4;

    for (let batchStart = 0; batchStart < pageGroups.length; batchStart += batchSize) {
      if (this.currentPackingId !== packingId || signal?.aborted) {
        throw new Error('Packing cancelled');
      }

      const batchEnd = Math.min(batchStart + batchSize, pageGroups.length);
      const batchPromises: Promise<PreviewPackingResult>[] = [];

      for (let pageIndex = batchStart; pageIndex < batchEnd; pageIndex++) {
        const promise = this.packPageWithWorker(
          pageIndex,
          pageGroups[pageIndex],
          packingId,
          signal,
          previewPages?.[pageIndex]
        ).then((result) => {
          completedPages++;
          onProgress?.(completedPages, pageGroups.length);
          return result;
        });

        batchPromises.push(promise);
      }

      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);

      if (batchEnd < pageGroups.length) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    return results.sort((a, b) => a.pageIndex - b.pageIndex);
  }

  /**
   * Pack single page using Worker
   */
  private async packPageWithWorker(
    pageIndex: number,
    pageGlyphs: TextRectangle[],
    packingId: string,
    signal?: AbortSignal,
    preview?: PreviewPageInput
  ): Promise<PreviewPackingResult> {
    if (pageGlyphs.length === 0) {
      return {
        pageIndex,
        rectangles: [],
        width: 0,
        height: 0
      };
    }

    // Filter zero-size glyphs before sending to worker
    const filteredIndices = pageGlyphs.flatMap(({ width, height }, index) => (width && height ? [index] : []));
    const filteredGlyphs = filteredIndices.map((index) => pageGlyphs[index]);

    // B4: If all glyphs were filtered out, return empty result
    if (filteredGlyphs.length === 0) {
      return {
        pageIndex,
        rectangles: [],
        width: 0,
        height: 0
      };
    }

    const glyphs = rasterizePreviewSources(filteredGlyphs,
      filteredIndices.map((index) => preview?.draws[index] ?? null), preview?.padding ?? 0, preview?.sources ?? []);
    await this.workerSemaphore.acquire();

    // B2: Check cancellation after acquiring semaphore
    if (this.currentPackingId !== packingId || signal?.aborted) {
      this.workerSemaphore.release();
      return {
        pageIndex,
        rectangles: [],
        width: 0,
        height: 0
      };
    }

    let worker: Worker | null = null;
    const taskId = `${packingId}-page-${pageIndex}`;

    try {
      worker = await autoPackerWorkerPool.getWorkerAsync();

      const workPromise = new Promise<PreviewPackingResult>((resolve, reject) => {
        const messageHandler = (event: MessageEvent) => {
          if (this.currentPackingId !== packingId) {
            return;
          }

          // B3: Handle error responses from worker
          if (event.data && event.data.error) {
            reject(new Error(`Worker packing error: ${event.data.error}`));
            return;
          }

          const response = event.data as { placements: ArrayBuffer; atlas: PackedGlyphPixels; error?: string };
          try {
            const atlas = unpackGlyphPixels(response.atlas);
            if (atlas.width !== atlas.height || atlas.width < 1 || atlas.width > 4096)
              throw new Error('Invalid preview atlas dimensions');
            const data = decodePreviewPlacements(response.placements, filteredGlyphs).map(({ index, x, y }) => ({
              ...filteredGlyphs[index],
              x,
              y
            }));

            let maxWidth = 0;
            let maxHeight = 0;
            data.forEach((rect) => {
              maxWidth = Math.max(maxWidth, rect.x + rect.width);
              maxHeight = Math.max(maxHeight, rect.y + rect.height);
            });

            resolve({
              pageIndex,
              rectangles: data,
              width: maxWidth,
              height: maxHeight,
              pixels: atlas.pixels,
              pixelSide: atlas.width
            });
          } catch (error) {
            reject(error);
          }
        };

        const errorHandler = (error: ErrorEvent) => {
          reject(new Error(`Worker error: ${error.message}`));
        };

        // I3: Store handler references for proper removeEventListener
        worker!.addEventListener('message', messageHandler);
        worker!.addEventListener('error', errorHandler);

        const task: PackingTask = {
          id: taskId,
          pageIndex,
          startTime: Date.now(),
          worker: worker!,
          reject,
          cleanup: () => {
            worker!.removeEventListener('message', messageHandler);
            worker!.removeEventListener('error', errorHandler);
            this.activeWorkers.delete(worker!);
            autoPackerWorkerPool.returnWorker(worker!);
            this.workerSemaphore.release();
          }
        };

        this.packingTasks.set(taskId, task);
        this.activeWorkers.add(worker!);

        const request = {
          id: pageIndex,
          sources: glyphs,
          padding: preview?.padding ?? 0,
          preview: true
        };
        worker!.postMessage(request, glyphs.map((glyph) => glyph.buffer as ArrayBuffer));
      });

      const result = await workPromise;

      const task = this.packingTasks.get(taskId);
      if (task) {
        task.cleanup();
        this.packingTasks.delete(taskId);
      }

      return result;
    } catch (error) {
      const task = this.packingTasks.get(taskId);
      if (task) {
        if (isPackingCancelled(error)) {
          // Cancellation - worker was already terminated by cancelPacking, just release semaphore
          this.activeWorkers.delete(task.worker);
          this.workerSemaphore.release();
        } else {
          task.cleanup();
        }
        this.packingTasks.delete(taskId);
      } else if (worker) {
        this.activeWorkers.delete(worker);
        autoPackerWorkerPool.returnWorker(worker);
        this.workerSemaphore.release();
      }

      throw error;
    }
  }

  /**
   * Error handling
   */
  private handleError(error: Error, context: string): void {
    if (isPackingCancelled(error)) {
      return;
    }

    console.error(`PackingEngine error in ${context}:`, error);

    if (this.config.enableSentry && typeof window !== 'undefined' && window.Sentry) {
      window.Sentry.captureException(error, {
        tags: {
          component: 'PackingEngine',
          context
        },
        extra: {
          stats: this.stats,
          packingId: this.currentPackingId
        }
      });
    }
  }

  /**
   * Get current statistics
   */
  getStats(): Readonly<PackingStats> {
    return { ...this.stats };
  }

  /**
   * Destroy engine and release resources
   */
  destroy(): void {
    this.cancelPacking();
    console.log('PackingEngine destroyed');
  }
}

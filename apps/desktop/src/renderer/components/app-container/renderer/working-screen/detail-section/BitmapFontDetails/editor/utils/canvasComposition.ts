import { type PackedGlyphPixels, packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import type { CanvasSource } from '../store/legend/types';
import CanvasCompositionWorker from '../workers/CanvasComposition.worker?worker';

export interface PixelSource {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export type CompositionSource = CanvasSource | PixelSource;

export interface AtlasItem {
  source: CompositionSource;
  sourceX: number;
  sourceY: number;
  width: number;
  height: number;
}

export interface PackedAtlasPage {
  pixels: Uint8Array;
  atlas: OffscreenCanvas;
  size: number;
  positions: Array<{ index: number; x: number; y: number }>;
}

function isPixelSource(source: CompositionSource): source is PixelSource {
  return 'pixels' in source;
}

function prepareSource(item: AtlasItem): PackedGlyphPixels {
  const { source, sourceX, sourceY, width, height } = item;
  if (![sourceX, sourceY, width, height].every((value) => Number.isInteger(value) && value >= 0))
    throw new RangeError('Invalid atlas source rectangle');
  if (isPixelSource(source)) {
    if (sourceX === 0 && sourceY === 0 && width === source.width && height === source.height)
      return packGlyphPixels(source);
    const pixels = new Uint8Array(width * height * 4);
    const columns = Math.max(0, Math.min(width, source.width - sourceX));
    const rows = Math.max(0, Math.min(height, source.height - sourceY));
    for (let row = 0; row < rows; row++) {
      const start = ((sourceY + row) * source.width + sourceX) * 4;
      pixels.set(source.pixels.subarray(start, start + columns * 4), row * width * 4);
    }
    return packGlyphPixels({ width, height, pixels });
  }
  const context = source.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) throw new Error('Could not read atlas source pixels');
  const image = context.getImageData(sourceX, sourceY, width, height);
  return packGlyphPixels({ width, height, pixels: new Uint8Array(image.data.buffer) });
}

interface WorkerSlot {
  worker: Worker;
  requests: Map<number, { resolve: (result: PackedAtlasPage) => void; reject: (error: Error) => void }>;
}

const workers: WorkerSlot[] = [];
let nextId = 0;
const sourceIds = new WeakMap<CompositionSource, number>();
let nextSourceId = 0;
const cache = new Map<string, Promise<PackedAtlasPage>>();
const cacheWeights = new Map<string, number>();
const MAX_CACHE_PIXELS = 16 * 1024 * 1024;
let cachedPixels = 0;

function createWorker(): WorkerSlot {
  const slot: WorkerSlot = { worker: new CanvasCompositionWorker(), requests: new Map() };
  slot.worker.onmessage = ({
    data
  }: MessageEvent<{
    id: number;
    atlas?: PackedGlyphPixels;
    positions?: PackedAtlasPage['positions'];
    error?: string;
  }>) => {
    const request = slot.requests.get(data.id);
    if (!request) return;
    slot.requests.delete(data.id);
    if (data.error || !data.atlas || !data.positions) {
      request.reject(new Error(data.error ?? 'Atlas worker returned an incomplete result'));
      return;
    }
    let packed: ReturnType<typeof unpackGlyphPixels>;
    try {
      packed = unpackGlyphPixels(data.atlas);
      if (packed.width !== packed.height || packed.width < 1 || packed.width > 4096)
        throw new RangeError('Invalid packed atlas dimensions');
    } catch (error) {
      request.reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const atlas = new OffscreenCanvas(packed.width, packed.height);
    const context = atlas.getContext('2d');
    if (!context) {
      request.reject(new Error('Could not create atlas canvas'));
      return;
    }
    const image = context.createImageData(packed.width, packed.height);
    image.data.set(packed.pixels);
    context.putImageData(image, 0, 0);
    request.resolve({ atlas, pixels: packed.pixels, size: packed.width, positions: data.positions });
  };
  slot.worker.onerror = (event) => {
    for (const request of slot.requests.values()) request.reject(new Error(event.message));
    slot.requests.clear();
    slot.worker.terminate();
    workers.splice(workers.indexOf(slot), 1);
  };
  workers.push(slot);
  return slot;
}

function getWorker(): WorkerSlot {
  const leastBusy = workers.reduce<WorkerSlot | undefined>(
    (best, slot) => (!best || slot.requests.size < best.requests.size ? slot : best),
    undefined
  );
  if (leastBusy?.requests.size === 0) return leastBusy;
  const limit = Math.min(4, Math.max(1, navigator.hardwareConcurrency || 2));
  return workers.length < limit ? createWorker() : leastBusy!;
}

export function packAtlasPage(items: AtlasItem[]): Promise<PackedAtlasPage> {
  const key = JSON.stringify(
    items.map(({ source, sourceX, sourceY, width, height }) => {
      let id = sourceIds.get(source);
      if (!id) {
        id = ++nextSourceId;
        sourceIds.set(source, id);
      }
      return [id, source.width, source.height, sourceX, sourceY, width, height];
    })
  );
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const task = new Promise<PackedAtlasPage>((resolve, reject) => {
    const id = ++nextId;
    let slot: WorkerSlot | undefined;
    try {
      const sources = items.map(prepareSource);
      slot = getWorker();
      slot.requests.set(id, { resolve, reject });
      slot.worker.postMessage(
        { id, sources },
        sources.map((source) => source.buffer as ArrayBuffer)
      );
    } catch (error) {
      slot?.requests.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  })
    .then((result) => {
      if (cache.get(key) === task) {
        // Account for both the display canvas and the straight RGBA buffer.
        const weight = 2 * result.size * result.size;
        cacheWeights.set(key, weight);
        cachedPixels += weight;
        while (cachedPixels > MAX_CACHE_PIXELS) {
          const oldest = cache.keys().next().value!;
          cache.delete(oldest);
          cachedPixels -= cacheWeights.get(oldest) ?? 0;
          cacheWeights.delete(oldest);
        }
      }
      return result;
    })
    .catch((error: unknown) => {
      if (cache.get(key) === task) {
        cache.delete(key);
        cachedPixels -= cacheWeights.get(key) ?? 0;
        cacheWeights.delete(key);
      }
      throw error;
    });
  cache.set(key, task);
  return task;
}

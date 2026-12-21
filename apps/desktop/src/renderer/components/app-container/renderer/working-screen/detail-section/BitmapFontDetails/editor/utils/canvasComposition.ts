import type { CanvasSource } from '../store/legend/types';
import type { DrawCommand, PixelSource } from '../workers/CanvasComposition.worker';
import CanvasCompositionWorker from '../workers/CanvasComposition.worker?worker';

export type { DrawCommand, PixelSource };

export type CompositionSource = CanvasSource | PixelSource;

function isPixelSource(source: CompositionSource | ImageBitmap): source is PixelSource {
  return 'pixels' in source;
}

interface WorkerSlot {
  worker: Worker;
  requests: Map<number, { resolve: (canvas: OffscreenCanvas) => void; reject: (error: Error) => void }>;
}

const workers: WorkerSlot[] = [];
let nextId = 0;
const canvasIds = new WeakMap<CompositionSource, number>();
let nextCanvasId = 0;
const cache = new Map<string, Promise<OffscreenCanvas>>();
const MAX_CACHE_PIXELS = 16 * 1024 * 1024;
const cacheWeights = new Map<string, number>();
let cachedPixels = 0;

function createWorker(): WorkerSlot {
  const slot: WorkerSlot = { worker: new CanvasCompositionWorker(), requests: new Map() };
  slot.worker.onmessage = ({ data }: MessageEvent<{ id: number; bitmap?: ImageBitmap; error?: string }>) => {
    const request = slot.requests.get(data.id);
    if (!request) {
      data.bitmap?.close();
      return;
    }
    slot.requests.delete(data.id);
    if (data.error || !data.bitmap) {
      request.reject(new Error(data.error ?? 'Canvas composition worker returned no bitmap'));
      return;
    }
    const canvas = new OffscreenCanvas(data.bitmap.width, data.bitmap.height);
    canvas.getContext('2d')?.drawImage(data.bitmap, 0, 0);
    data.bitmap.close();
    request.resolve(canvas);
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

export function composeCanvas(
  width: number,
  height: number,
  sources: CompositionSource[],
  commands: DrawCommand[],
  useCache = false
): Promise<OffscreenCanvas> {
  const key = useCache
    ? JSON.stringify([
        width,
        height,
        sources.map((source) => {
          let id = canvasIds.get(source);
          if (!id) {
            id = ++nextCanvasId;
            canvasIds.set(source, id);
          }
          return [id, source.width, source.height];
        }),
        commands
      ])
    : '';
  if (useCache) {
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
  }
  const task = new Promise<OffscreenCanvas>((resolve, reject) => {
    const id = ++nextId;
    void Promise.all(sources.map((source) => (isPixelSource(source) ? source : createImageBitmap(source))))
      .then((prepared) => {
        const bitmaps = prepared.filter((source): source is ImageBitmap => !isPixelSource(source));
        let slot: WorkerSlot | undefined;
        try {
          slot = getWorker();
          slot.requests.set(id, { resolve, reject });
          slot.worker.postMessage({ id, width, height, sources: prepared, commands }, bitmaps);
        } catch (error) {
          slot?.requests.delete(id);
          bitmaps.forEach((bitmap) => bitmap.close());
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      })
      .catch((reason: unknown) => {
        reject(reason instanceof Error ? reason : new Error(String(reason)));
      });
  }).catch((error: unknown) => {
    if (useCache && cache.get(key) === task) {
      cache.delete(key);
      cachedPixels -= cacheWeights.get(key) ?? 0;
      cacheWeights.delete(key);
    }
    throw error;
  });
  const pixels = width * height;
  if (useCache && pixels <= MAX_CACHE_PIXELS) {
    cache.set(key, task);
    cacheWeights.set(key, pixels);
    cachedPixels += pixels;
    while (cachedPixels > MAX_CACHE_PIXELS) {
      const oldest = cache.keys().next().value!;
      cache.delete(oldest);
      cachedPixels -= cacheWeights.get(oldest) ?? 0;
      cacheWeights.delete(oldest);
    }
  }
  return task;
}

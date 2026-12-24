import { IMAGE_FILL, IMAGE_INNER_SHADOW, IMAGE_SHADOW, IMAGE_STROKE } from './imageGlyphEffects';
import { type RenderedImage,renderImageGlyphInWorker } from './imageGlyphWorker';
import { getPatternImage } from './stores/styleSetterFactory';
import type { StyleData } from './stores/styleStore';
import type { CanvasSource } from './types';

const sourceIds = new WeakMap<CanvasSource, number>();
let nextSourceId = 0;
interface CacheEntry {
  task: Promise<RenderedImage>;
  bytes: number;
}

const cache = new Map<string, CacheEntry>();
const MAX_CACHE_BYTES = 64 * 1024 * 1024;
let cachedBytes = 0;

/** Share the same in-flight binary and display canvas between preview, mip packing and export. */
export function getImageGlyphPreview(
  raw: CanvasSource,
  flags: number,
  style: StyleData,
  scale = 1
): Promise<RenderedImage> {
  let sourceId = sourceIds.get(raw);
  if (!sourceId) {
    sourceId = ++nextSourceId;
    sourceIds.set(raw, sourceId);
  }
  const key = JSON.stringify([
    sourceId,
    raw.width,
    raw.height,
    flags,
    scale,
    flags & IMAGE_FILL ? style.fill : null,
    flags & IMAGE_STROKE ? style.stroke : null,
    flags & IMAGE_SHADOW ? style.shadow : null,
    flags & IMAGE_INNER_SHADOW ? style.innerShadow : null,
    flags & IMAGE_FILL && style.fill.type === 2 ? getPatternImage('fill')?.src : null,
    flags & IMAGE_STROKE && style.stroke.type === 2 ? getPatternImage('stroke')?.src : null
  ]);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.task;
  }
  const task = renderImageGlyphInWorker(raw, flags, style, scale)
    .then((result) => {
      const entry = cache.get(key);
      if (entry?.task === task) {
        entry.bytes = result.canvas.width * result.canvas.height * 4 + (result.binary?.byteLength ?? 0);
        cachedBytes += entry.bytes;
        for (const [oldest, item] of cache) {
          if (cachedBytes <= MAX_CACHE_BYTES) break;
          cache.delete(oldest);
          cachedBytes -= item.bytes;
        }
      }
      return result;
    })
    .catch((error: unknown) => {
      if (cache.get(key)?.task === task) cache.delete(key);
      throw error;
    });
  cache.set(key, { task, bytes: 0 });
  return task;
}

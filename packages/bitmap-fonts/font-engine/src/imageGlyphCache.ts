import { FillType, ImageEffectFlag } from './enums';
import type {
  CacheEntry,
  CanvasSource,
  IImageGlyphCache,
  IImageGlyphRenderer,
  RenderedImage,
  Resources,
  StyleData
} from './types';

export class ImageGlyphCache implements IImageGlyphCache {
  static readonly #MAX_CACHE_BYTES = 64 * 1024 * 1024;

  readonly #render: IImageGlyphRenderer['render'];
  readonly #getPatternImage: Resources['getPatternImage'];
  readonly #sourceIds = new WeakMap<CanvasSource | HTMLImageElement, number>();
  readonly #entries = new Map<string, CacheEntry>();
  #nextSourceId = 0;
  #cachedBytes = 0;

  constructor(render: IImageGlyphRenderer['render'], getPatternImage: Resources['getPatternImage']) {
    this.#render = render;
    this.#getPatternImage = getPatternImage;
  }

  #identity(source: CanvasSource | HTMLImageElement) {
    let id = this.#sourceIds.get(source);
    if (id === undefined) {
      id = ++this.#nextSourceId;
      this.#sourceIds.set(source, id);
    }
    return id;
  }

  #patternKey(target: 'fill' | 'stroke') {
    const image = this.#getPatternImage(target);
    return image ? [this.#identity(image), image.src] : null;
  }

  #key(raw: CanvasSource, flags: number, style: StyleData, scale: number) {
    return JSON.stringify([
      this.#identity(raw),
      raw.width,
      raw.height,
      flags,
      scale,
      flags & ImageEffectFlag.FILL ? style.fill : null,
      flags & ImageEffectFlag.STROKE ? style.stroke : null,
      flags & ImageEffectFlag.SHADOW ? style.shadow : null,
      flags & ImageEffectFlag.INNER_SHADOW ? style.innerShadow : null,
      flags & ImageEffectFlag.FILL && style.fill.type === FillType.IMAGE ? this.#patternKey('fill') : null,
      flags & ImageEffectFlag.STROKE && style.stroke.type === FillType.IMAGE ? this.#patternKey('stroke') : null
    ]);
  }

  #evict() {
    for (const [key, entry] of this.#entries) {
      if (this.#cachedBytes <= ImageGlyphCache.#MAX_CACHE_BYTES) break;
      this.#entries.delete(key);
      this.#cachedBytes -= entry.bytes;
    }
  }

  /** Share the same in-flight binary and display canvas between preview, mip packing and export. */
  readonly getPreview = (raw: CanvasSource, flags: number, style: StyleData, scale = 1): Promise<RenderedImage> => {
    const key = this.#key(raw, flags, style, scale);
    const hit = this.#entries.get(key);
    if (hit) {
      this.#entries.delete(key);
      this.#entries.set(key, hit);
      return hit.task;
    }
    const task = this.#render(raw, flags, style, scale)
      .then((result) => {
        const entry = this.#entries.get(key);
        if (entry?.task === task) {
          entry.bytes = result.canvas.width * result.canvas.height * 4 + result.binary.byteLength;
          this.#cachedBytes += entry.bytes;
          this.#evict();
        }
        return result;
      })
      .catch((error: unknown) => {
        if (this.#entries.get(key)?.task === task) this.#entries.delete(key);
        throw error;
      });
    this.#entries.set(key, { task, bytes: 0 });
    return task;
  };
}

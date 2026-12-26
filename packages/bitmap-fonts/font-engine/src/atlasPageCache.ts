import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import type {
  BakedEntries,
  CachedPage,
  CanvasSource,
  CompositeEntries,
  IFontWorkerPool,
  IPageCache,
  PageData
} from './types';

// A base preview page is only a hint. Mip pixels, crops and sprite numbering can change independently.
export class PageCache implements IPageCache {
  readonly #pool: IFontWorkerPool;
  readonly #pages = new WeakMap<CanvasSource, CachedPage>();

  constructor(pool: IFontWorkerPool) {
    this.#pool = pool;
  }

  pagePlacements(canvas: CanvasSource) {
    const data = this.#pages.get(canvas);
    if (!data) throw new Error('Missing atlas worker placements');
    return data.placementData;
  }

  static #equalBytes(a: Uint8Array, b: Uint8Array) {
    return a === b || (a.length === b.length && !a.some((element, index) => element !== b[index]));
  }

  #display(width: number, height: number, pixels: Uint8Array, data: PageData) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not display font atlas');
    const image = context.createImageData(width, height);
    image.data.set(pixels);
    context.putImageData(image, 0, 0);
    this.#pages.set(canvas, { ...data, pixels, finished: false });
    return canvas;
  }

  rememberFinishedPage(raw: CanvasSource, canvas: OffscreenCanvas, pixels: Uint8Array) {
    const data = this.#pages.get(raw);
    if (data) this.#pages.set(canvas, { ...data, pixels, finished: true });
  }

  hasFinishedPage(canvas: CanvasSource): canvas is OffscreenCanvas {
    return this.#pages.get(canvas)?.finished === true;
  }

  async bakedPage(entries: BakedEntries, previous?: CanvasSource) {
    const cached = previous && this.#pages.get(previous);
    if (
      previous &&
      cached?.mode === 'baked' &&
      cached.entries.length === entries.length &&
      entries.every(({ binary, level, previewGlyphId, crop }, index) => {
        const old = cached.entries[index];
        return (
          old.level === level &&
          old.previewGlyphId === previewGlyphId &&
          old.crop?.x === crop?.x &&
          old.crop?.y === crop?.y &&
          old.crop?.width === crop?.width &&
          old.crop?.height === crop?.height &&
          PageCache.#equalBytes(binary, old.binary)
        );
      })
    )
      return { canvas: previous, pixels: cached.pixels, placements: cached.placements };
    const packed = await this.#pool.run('baked', entries);
    if (!packed) throw new Error('Font glyphs cannot fit in one 4096 × 4096 px atlas.');
    const { width, height, pixels } = unpackGlyphPixels(packed.atlas);
    if (width !== height) throw new Error('Expected a square baked atlas');
    const { placements } = packed;
    const canvas = this.#display(width, height, pixels, {
      mode: 'baked',
      entries,
      placements,
      placementData: packed.placementData
    });
    return { canvas, pixels, placements };
  }

  async compositePage(entries: CompositeEntries, previous?: CanvasSource) {
    const cached = previous && this.#pages.get(previous);
    if (
      previous &&
      cached?.mode === 'composite' &&
      cached.entries.length === entries.length &&
      entries.every(({ binary, x, y }, index) => {
        const old = cached.entries[index];
        return old.x === x && old.y === y && PageCache.#equalBytes(binary, old.binary);
      })
    )
      return { canvas: previous, pixels: cached.pixels, glyphs: cached.glyphs, nextSprite: cached.nextSprite };
    const { width, height, pixels, glyphs, nextSprite, placementData } = await this.#pool.run('composite', entries);
    const canvas = this.#display(width, height, pixels, {
      mode: 'composite',
      entries,
      glyphs,
      nextSprite,
      placementData
    });
    return { canvas, pixels, glyphs, nextSprite };
  }
}

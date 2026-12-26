import { layoutGlyphPreview } from '@snowb/export-core/compositor-wasm';

import type { IFontPreview, IFontWorkerPool, PreviewGeometry, PreviewLayout, PreviewSource } from './types';

export class FontPreview implements IFontPreview {
  readonly #pool: IFontWorkerPool;
  #source?: PreviewSource;
  #ready?: Promise<void>;
  #upload?: AbortController;
  #lastLayout?: PreviewLayout;
  #pending?: AbortController;

  constructor(pool: IFontWorkerPool) {
    this.#pool = pool;
  }

  #prepareSource(font: PreviewSource) {
    if (this.#source === font && this.#ready) return this.#ready;

    this.#upload?.abort();
    this.#upload = new AbortController();
    const ready = this.#pool.run(
      'previewSource',
      { directory: font.previewDirectory, pages: font.atlasPixels },
      this.#upload.signal
    );
    this.#source = font;
    this.#ready = ready;
    void ready.catch(() => {
      if (this.#ready === ready) {
        this.#source = undefined;
        this.#ready = undefined;
      }
    });
    return ready;
  }

  async render(
    font: PreviewSource,
    geometry: PreviewGeometry,
    text: string,
    baselineSpan: number,
    signal?: AbortSignal
  ) {
    signal?.throwIfAborted();
    this.#pending?.abort();
    const controller = new AbortController();
    this.#pending = controller;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      await this.#prepareSource(font);
      controller.signal.throwIfAborted();
      const { levelIndex, layerScale, lineHeight, sizeRatio, drawYOffset } = geometry;
      const level = font.levels[levelIndex];
      const span = baselineSpan * sizeRatio;
      const cached = this.#lastLayout;
      const data =
        cached &&
        cached.level === level &&
        cached.text === text &&
        cached.layerScale === layerScale &&
        cached.lineHeight === lineHeight &&
        cached.span === span
          ? cached.data
          : await layoutGlyphPreview(level, text, layerScale, lineHeight, span);
      controller.signal.throwIfAborted();
      this.#lastLayout = { level, text, layerScale, lineHeight, span, data };
      const frame = await this.#pool.run(
        'preview',
        { level: levelIndex, layout: data, scale: layerScale, drawYOffset },
        controller.signal
      );
      return { level, text, scale: layerScale, lineHeight, data, frame };
    } finally {
      signal?.removeEventListener('abort', abort);
      if (this.#pending === controller) this.#pending = undefined;
    }
  }

  dispose() {
    this.#pending?.abort();
    this.#upload?.abort();
    this.#pending = undefined;
    this.#upload = undefined;
    this.#source = undefined;
    this.#ready = undefined;
    this.#lastLayout = undefined;
  }
}

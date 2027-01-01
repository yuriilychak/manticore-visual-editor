import { type ComposeFont, layoutGlyphPreview, renderNativePreview } from '@snowb/export-core/compositor';

import type { IFontPreview, IFontWorkerPool, PreviewGeometry, PreviewLayout, PreviewSource } from './types';

export class FontPreview implements IFontPreview {
  readonly #pool: IFontWorkerPool;
  readonly #compose?: ComposeFont;
  #idle = Promise.resolve();
  #source?: PreviewSource;
  #ready?: Promise<void>;
  #generation?: Uint8Array;
  #upload?: AbortController;
  #lastLayout?: PreviewLayout;
  #pending?: AbortController;

  constructor(pool: IFontWorkerPool, compose?: ComposeFont) {
    this.#compose = compose;
    this.#pool = pool;
  }

  #prepareSource(font: PreviewSource) {
    if (this.#source === font && this.#ready) return this.#ready;

    this.#upload?.abort();
    this.#upload = new AbortController();
    const previous = this.#source;
    const generation = this.#generation;
    this.#generation = undefined;
    const reuse = generation && previous && font.atlasPixels.some((pixels, i) => pixels === previous.atlasPixels[i]);
    const ready = this.#compose
      ? (reuse
          ? this.#compose('previewUpdate', [
              generation,
              font.previewDirectory,
              ...font.atlasPixels.map((pixels, i) => (pixels === previous.atlasPixels[i] ? new Uint8Array() : pixels))
            ])
          : this.#compose('previewSource', [font.previewDirectory, ...font.atlasPixels])
        ).then(([token]) => {
          if (this.#source === font) this.#generation = token;
        })
      : this.#pool.run(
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
    let release: (() => void) | undefined;
    try {
      // Keep one native preview in flight. Superseded edits skip the IPC queue.
      if (this.#compose) {
        const previous = this.#idle;
        this.#idle = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        controller.signal.throwIfAborted();
      }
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
          : await layoutGlyphPreview(level, text, layerScale, lineHeight, span, this.#compose);
      controller.signal.throwIfAborted();
      this.#lastLayout = { level, text, layerScale, lineHeight, span, data };
      const request = { level: levelIndex, layout: data, scale: layerScale, drawYOffset };
      const frame = this.#compose
        ? await renderNativePreview(this.#compose, request)
        : await this.#pool.run('preview', request, controller.signal);
      controller.signal.throwIfAborted();
      return { level, text, scale: layerScale, lineHeight, data, frame };
    } finally {
      release?.();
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
    this.#generation = undefined;
  }
}

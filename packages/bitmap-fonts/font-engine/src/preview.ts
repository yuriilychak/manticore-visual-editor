import type { ExportProjectData } from '@snowb/export-core';
import { layoutGlyphPreview } from '@snowb/export-core/compositor-wasm';

import type { FontWorkerPool } from './FontWorkerPool';

export interface PreviewSource {
  previewDirectory: Uint8Array;
  atlasPixels: Uint8Array[];
  levels: ExportProjectData[];
  sizes: number[];
  selectIndex: (size: number) => number;
}
export function previewGeometry(
  font: PreviewSource | null,
  fontSize: number,
  zoom: number,
  output: { size: number; lineHeight: number }
) {
  const levelIndex = font?.selectIndex(fontSize * zoom) ?? 0;
  const sizeRatio = fontSize / output.size;
  const lineHeight = fontSize * (output.lineHeight / output.size);
  return {
    levelIndex,
    level: font?.levels[levelIndex] ?? null,
    sizeRatio,
    lineHeight,
    drawYOffset: Math.max((lineHeight - fontSize) / 2, 0),
    layerScale: fontSize / (font?.sizes[levelIndex] ?? output.size)
  };
}
export function createPreview(pool: FontWorkerPool) {
  let source: PreviewSource | undefined;
  let ready: Promise<void> | undefined;
  let upload: AbortController | undefined;
  let lastLayout:
    | {
        level: ExportProjectData;
        text: string;
        layerScale: number;
        lineHeight: number;
        span: number;
        data: Awaited<ReturnType<typeof layoutGlyphPreview>>;
      }
    | undefined;
  let pending: AbortController | undefined;
  return {
    async render(
      font: PreviewSource,
      geometry: ReturnType<typeof previewGeometry>,
      text: string,
      baselineSpan: number,
      signal?: AbortSignal
    ) {
      signal?.throwIfAborted();
      pending?.abort();
      const controller = (pending = new AbortController());
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      try {
        if (source !== font) {
          upload?.abort();
          upload = new AbortController();
          source = font;
          ready = pool.run(
            'previewSource',
            { directory: font.previewDirectory, pages: font.atlasPixels },
            upload.signal
          );
          const current = ready;
          void ready.catch(() => {
            if (ready === current) source = undefined;
          });
        }
        await ready;
        controller.signal.throwIfAborted();
        const { levelIndex, layerScale, lineHeight, sizeRatio, drawYOffset } = geometry;
        const level = font.levels[levelIndex];
        const span = baselineSpan * sizeRatio;
        const data =
          lastLayout &&
          lastLayout.level === level &&
          lastLayout.text === text &&
          lastLayout.layerScale === layerScale &&
          lastLayout.lineHeight === lineHeight &&
          lastLayout.span === span
            ? lastLayout.data
            : await layoutGlyphPreview(level, text, layerScale, lineHeight, span);
        controller.signal.throwIfAborted();
        lastLayout = { level, text, layerScale, lineHeight, span, data };
        const frame = await pool.run(
          'preview',
          { level: levelIndex, layout: data, scale: layerScale, drawYOffset },
          controller.signal
        );
        return { level, text, scale: layerScale, lineHeight, data, frame };
      } finally {
        signal?.removeEventListener('abort', abort);
      }
    },
    dispose() {
      pending?.abort();
      upload?.abort();
      source = undefined;
      ready = undefined;
      lastLayout = undefined;
    }
  };
}

export type PreviewResult = Awaited<ReturnType<ReturnType<typeof createPreview>['render']>>;

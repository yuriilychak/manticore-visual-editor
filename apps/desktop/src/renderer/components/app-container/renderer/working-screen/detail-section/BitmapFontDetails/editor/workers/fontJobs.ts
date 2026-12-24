import {
  createPreviewRenderer,
  initializeCompositor,
  packBakedGlyphLevels,
  packCompositePage,
  type PreviewFrameRequest
} from '@snowb/export-core/compositor-wasm';

import { image, text } from './fontEffects';
import { kerning, measure, register } from './fontRaster';

let preview: Awaited<ReturnType<typeof createPreviewRenderer>> | undefined;
export const handlers = {
  init: initializeCompositor,
  register,
  measure,
  kerning,
  text,
  image,
  baked: (entries: Parameters<typeof packBakedGlyphLevels>[0]) => packBakedGlyphLevels(entries),
  composite: (entries: Parameters<typeof packCompositePage>[0]) => packCompositePage(entries, 0),
  async previewSource({ directory, pages }: { directory: Uint8Array; pages: Uint8Array[] }) {
    preview?.dispose();
    preview = undefined;
    preview = await createPreviewRenderer(directory, pages);
  },
  preview(request: PreviewFrameRequest) {
    if (!preview) throw new Error('Missing font preview snapshot');
    return preview.render(request);
  }
};

export type JobKind = keyof typeof handlers;
export type JobInput<K extends JobKind> = Parameters<(typeof handlers)[K]>[0];
export type JobResult<K extends JobKind> = Awaited<ReturnType<(typeof handlers)[K]>>;
export type FontJob = { [K in JobKind]: { kind: K; input: JobInput<K> } }[JobKind];

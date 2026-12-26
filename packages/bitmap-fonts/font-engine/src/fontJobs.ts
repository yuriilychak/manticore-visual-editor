import {
  createPreviewRenderer,
  initializeCompositor,
  packBakedGlyphLevels,
  packCompositePage,
  type PreviewFrameRequest
} from '@snowb/export-core/compositor-wasm';

import { image, text } from './fontEffects';
import { kerning, measure, register } from './fontRaster';
import type { PreviewUpload } from './types';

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
  async previewSource({ directory, pages }: PreviewUpload) {
    preview?.dispose();
    preview = undefined;
    preview = await createPreviewRenderer(directory, pages);
  },
  preview(request: PreviewFrameRequest) {
    if (!preview) throw new Error('Missing font preview snapshot');
    return preview.render(request);
  }
};

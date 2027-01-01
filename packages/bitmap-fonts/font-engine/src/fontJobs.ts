import { registerWorkerFace } from '@snowb/browser-core';
import { sourceKerningRows } from '@snowb/export-core';
import {
  type ComposeFont,
  createPreviewRenderer,
  extractSourceKerning,
  packBakedGlyphLevels,
  packCompositePage,
  type PreviewFrameRequest
} from '@snowb/export-core/compositor';
import { FontkitFontAdapter } from '@snowb/font-core';
import type { FontRenderConfig } from '@snowb/font-renderer';

import type {
  CharacterChunk,
  ChunkFont,
  FontJobHandlers,
  FontRegistration,
  IFontJobs,
  JobInput,
  JobKind,
  KerningChunk,
  ParsedFont,
  PreviewUpload,
  TextChunk
} from './types';
import { applyImageEffects, applyTextEffects, rasterize } from './utils';

export class FontJobs implements IFontJobs {
  readonly #parsed = new Map<number, ParsedFont>();
  #preview?: Awaited<ReturnType<typeof createPreviewRenderer>>;

  compose?: ComposeFont;
  readonly image = (input: JobInput<'image'>) => applyImageEffects(input, this.compose);
  readonly baked = packBakedGlyphLevels;
  readonly composite = packCompositePage;

  run<K extends JobKind>(this: FontJobHandlers, kind: K, input: JobInput<K>) {
    return this[kind](input);
  }

  async register({ id, bytes, family }: FontRegistration) {
    const font = FontkitFontAdapter.create(bytes);
    await registerWorkerFace(family, bytes);
    this.#parsed.set(id, { bytes, font });
  }

  #resolveFont(font: ChunkFont): FontRenderConfig {
    return {
      ...font,
      fonts: font.fonts.map(({ id, variationAxes }) => {
        const opentype = this.#parsed.get(id)?.font;
        if (!opentype) throw new Error('Unregistered bitmap font source');
        return { opentype, variationAxes };
      })
    };
  }

  async measure(chunk: CharacterChunk) {
    const { glyphs } = await rasterize(chunk, this.#resolveFont(chunk.font), false, this.compose);
    return glyphs;
  }

  async text(chunk: TextChunk) {
    const raster = await rasterize(chunk, this.#resolveFont(chunk.font), true, this.compose);
    return applyTextEffects(chunk, raster, this.compose);
  }

  async kerning({ id, start, end, ...group }: KerningChunk) {
    const source = this.#parsed.get(id);
    if (!source) throw new Error('Unregistered kerning source');
    const rows = await extractSourceKerning(source.bytes, group.text, start, end, group.variationSettings);
    // An empty vector is a successful scan. Only unsupported inputs need fontkit.
    const pairs =
      rows === null
        ? sourceKerningRows({ ...group, font: source.font }, start, end)
        : rows.map((row) => ({ ...row, size: group.size }));
    return { pairs };
  }

  async previewSource({ directory, pages }: PreviewUpload) {
    this.#disposePreview();
    this.#preview = await createPreviewRenderer(directory, pages);
  }

  preview(request: PreviewFrameRequest) {
    if (!this.#preview) throw new Error('Missing font preview snapshot');
    return this.#preview.render(request);
  }

  #disposePreview() {
    this.#preview?.dispose();
    this.#preview = undefined;
  }

  dispose() {
    this.#disposePreview();
    this.#parsed.clear();
  }
}

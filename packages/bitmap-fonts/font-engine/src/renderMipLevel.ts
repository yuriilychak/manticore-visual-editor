import type { ExportProjectData } from '@snowb/export-core';
import { type MipImageMetrics, scaleMipMetrics } from '@snowb/export-core/compositor-wasm';

import type { CanvasSource, GenerationInput } from './contracts';

export interface ImageMipSource {
  canvas: CanvasSource;
  padding: number;
}

export async function renderMipLevel(
  base: ExportProjectData,
  size: number,
  input: GenerationInput,
  imageSources: ReadonlyMap<string, ImageMipSource> = new Map()
): Promise<ExportProjectData> {
  const baseSize = base.outputFont?.size ?? base.style.font.size;
  const scale = size / baseSize;
  const { glyphs } = await input.measure(scale);
  const images = new Map<string, MipImageMetrics>();
  for (const glyph of input.images) {
    const image = imageSources.get(glyph.letter);
    images.set(glyph.letter, {
      width: image?.canvas.width ?? glyph.width,
      height: image?.canvas.height ?? glyph.height,
      trimOffsetLeft: image ? glyph.naturalTrimOffsetLeft : glyph.trimOffsetLeft,
      trimOffsetTop: image ? glyph.naturalTrimOffsetTop : glyph.trimOffsetTop,
      source: image ? { scale: glyph.scale, padding: image.padding } : undefined
    });
  }
  const { dimensions, glyphList, ...metrics } = await scaleMipMetrics(base, size, images);
  return {
    ...base,
    ...metrics,
    glyphList: glyphList.map((glyph) => {
      const image = dimensions.get(glyph.letter);
      const rendered = image ?? glyphs.get(glyph.letter);
      return {
        ...glyph,
        x: 0,
        y: 0,
        page: 0,
        width: rendered?.width ?? 0,
        height: rendered?.height ?? 0,
        fontWidth: image ? glyph.fontWidth : (glyphs.get(glyph.letter)?.fontWidth ?? glyph.fontWidth),
        trimOffsetLeft: rendered?.trimOffsetLeft ?? 0,
        trimOffsetTop: rendered?.trimOffsetTop ?? 0
      };
    }),
    packCanvases: []
  };
}

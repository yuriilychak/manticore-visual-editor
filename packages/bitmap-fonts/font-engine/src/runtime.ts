import { type ComposeFont, writeRuntimeSnapshot } from '@snowb/export-core/compositor';
import { getAtlasPageByLetter, type GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { AtlasSprite } from 'atlas-output-pipeline';

import type { SharedFontFamily } from './sharedFontFamily';
import type { FontFamily, GenerationInput, Operation, RuntimeFile, RuntimeOutput } from './types';

export async function exportRuntime(
  input: GenerationInput,
  families: SharedFontFamily,
  { onProgress, signal }: Operation = {},
  compose?: ComposeFont
): Promise<RuntimeOutput> {
  signal?.throwIfAborted();
  onProgress?.(`Reading preview atlases for ${input.sizes.length} font sizes`, 0, 4);
  const family = await families.currentFamily(input);
  return writeRuntimeFamily(input.project.name, input.output, family, { onProgress, signal }, input.groups, compose);
}

export async function writeRuntimeFamily(
  name: string,
  { size, sizeRange, composit }: GenerationInput['output'],
  family: Pick<FontFamily, 'levels' | 'atlasPixels' | 'previewDirectory' | 'metricBinary' | 'kerningBinary'> & {
    atlases: { width: number; height: number }[];
  },
  { onProgress, signal }: Operation = {},
  groups: GlyphGroup[],
  compose?: ComposeFont,
  ownership: 'copy' | 'consume' = 'copy'
): Promise<RuntimeOutput> {
  signal?.throwIfAborted();
  const { levels, atlases, atlasPixels, previewDirectory, metricBinary, kerningBinary } = family;
  const sideCount = atlases.length - 1;
  if (sideCount > 64) throw new Error('A runtime font supports at most 64 side atlases.');
  const font = await writeRuntimeSnapshot(
    name,
    composit,
    [size, ...sizeRange],
    levels.map((level) => level.outputFont?.lineHeight ?? 0),
    sideCount,
    previewDirectory,
    metricBinary,
    kerningBinary,
    compose
  );
  const files: RuntimeFile[] = [
    { name: 'font.mbf', data: font.main },
    ...font.sides.map(({ id, data }) => ({ name: `font-${id}.mbf`, data }))
  ];
  const pageByLetter = getAtlasPageByLetter(groups);
  const rectangles = atlases.map(() => new Map<number, AtlasSprite>());
  for (const level of levels) {
    for (const glyph of level.glyphList) {
      const page = rectangles[pageByLetter.get(glyph.letter) ?? 0];
      // Composite layers can reuse one placement. Its last pixel uniquely identifies it.
      const add = (x: number, y: number, width: number, height: number) => {
        if (width && height)
          page.set((y + height - 1) * 4096 + x + width - 1, { x, y, width, height, scaleFix: false });
      };
      if (glyph.effects) {
        for (const layers of glyph.effects.values())
          for (const layer of layers) add(layer.x, layer.y, layer.width, layer.height);
      } else add(glyph.x + level.layout.padding, glyph.y + level.layout.padding, glyph.width, glyph.height);
    }
  }
  const pages = atlases.map(({ width, height }, page) => ({
    name: page === 0 ? 'font' : `font-${page}`,
    width,
    height,
    marginsApplied: false as const,
    sprites: [...rectangles[page].values()],
    // Saved export owns its decoded buffers. A live editor must keep its pages.
    pixels: ownership === 'consume' ? atlasPixels[page] : atlasPixels[page].slice()
  }));
  signal?.throwIfAborted();
  onProgress?.(`Preparing ${pages.length} atlas pages`, 1, 4);
  return { files, pages };
}

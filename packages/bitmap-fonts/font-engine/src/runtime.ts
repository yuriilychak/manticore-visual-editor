import { writeRuntimeSnapshot } from '@snowb/export-core/compositor-wasm';

import type { SharedFontFamily } from './sharedFontFamily';
import type { FontFamily, GenerationInput, Operation, RuntimeFile, RuntimeOutput } from './types';

export async function exportRuntime(
  input: GenerationInput,
  families: SharedFontFamily,
  { onProgress, signal }: Operation = {}
): Promise<RuntimeOutput> {
  signal?.throwIfAborted();
  onProgress?.(`Reading preview atlases for ${input.sizes.length} font sizes`, 0, 4);
  const family = await families.currentFamily(input);
  return writeRuntimeFamily(input.project.name, input.output, family, { onProgress, signal });
}

export async function writeRuntimeFamily(
  name: string,
  { size, sizeRange, composit }: GenerationInput['output'],
  family: Pick<
    FontFamily,
    'levels' | 'atlases' | 'atlasPixels' | 'previewDirectory' | 'metricBinary' | 'kerningBinary'
  >,
  { onProgress, signal }: Operation = {}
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
    kerningBinary
  );
  const files: RuntimeFile[] = [
    { name: 'font.mbf', data: font.main },
    ...font.sides.map(({ id, data }) => ({ name: `font-${id}.mbf`, data }))
  ];
  const pages = atlases.map(({ width, height }, page) => ({
    name: page === 0 ? 'font' : `font-${page}`,
    width,
    height,
    marginsApplied: true as const,
    // Keep the saved snapshot available after transferring the jobs.
    pixels: atlasPixels[page].slice()
  }));
  signal?.throwIfAborted();
  onProgress?.(`Preparing ${pages.length} atlas pages`, 1, 4);
  return { files, pages };
}

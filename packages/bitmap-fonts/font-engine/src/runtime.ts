import { writeRuntimeSnapshot } from '@snowb/export-core/compositor-wasm';

import type { GenerationInput, Operation, RuntimeOutput, RuntimeFile } from './contracts';
import type { createFamilies } from './sharedFontFamily';

export async function exportRuntime(
  input: GenerationInput,
  families: ReturnType<typeof createFamilies>,
  { onProgress, signal }: Operation = {}
): Promise<RuntimeOutput> {
  signal?.throwIfAborted();
  const {
    project,
    sizes,
    output: { size, sizeRange, composit }
  } = input;
  onProgress?.(`Reading preview atlases for ${sizes.length} font sizes`, 0, 4);
  const { levels, atlases, atlasPixels, previewDirectory, metricBinary, kerningBinary } =
    await families.currentFamily(input);
  signal?.throwIfAborted();
  const sideCount = atlases.length - 1;
  if (sideCount > 64) throw new Error('A runtime font supports at most 64 side atlases.');
  const font = await writeRuntimeSnapshot(
    project.name,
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

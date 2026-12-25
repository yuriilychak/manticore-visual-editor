import { getFontMipSizes, writeRuntimeSnapshot } from '@snowb/export-core/compositor-wasm';
import type { AtlasOutputJob } from 'atlas-output-pipeline';
import { getExportProjectData } from 'src/store/legend';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';

import { getFontSnapshot } from './sharedFontFamily';

export interface GeneratedRuntimeFile {
  name: string;
  data: Uint8Array;
}

/** Build from the packed editor state. The caller saves all files as one generation. */
export async function generateRuntimeFont(
  assetId: number,
  onProgress: (stage: string, done: number, total: number) => void
): Promise<{ files: GeneratedRuntimeFile[]; jobs: AtlasOutputJob[] }> {
  const project = getExportProjectData();
  const { size, sizeRange, composit } = styleStore$.outputFont.get();
  const groups = projectStore$.glyphGroups.get();
  const sizes = await getFontMipSizes(size, sizeRange[0], sizeRange[1]);
  onProgress(`Reading preview atlases for ${sizes.length} font sizes`, 0, 4);
  const { levels, atlases, atlasPixels, previewDirectory, metricBinary, kerningBinary } = await getFontSnapshot(
    project,
    sizes,
    groups
  );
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
  const files: GeneratedRuntimeFile[] = [
    { name: 'font.mbf', data: font.main },
    ...font.sides.map(({ id, data }) => ({ name: `font-${id}.mbf`, data }))
  ];
  const jobs: AtlasOutputJob[] = atlases.map(({ width, height }, page) => ({
    assetId,
    subfolder: 'generated',
    name: page === 0 ? 'font' : `font-${page}`,
    width,
    height,
    marginsApplied: true,
    // Keep the saved snapshot available after transferring the jobs.
    pixels: atlasPixels[page].slice()
  }));
  onProgress(`Preparing ${jobs.length} atlas pages`, 1, 4);
  return { files, jobs };
}

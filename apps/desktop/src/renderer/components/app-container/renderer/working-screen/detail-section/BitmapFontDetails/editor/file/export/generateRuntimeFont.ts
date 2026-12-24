import { getFontMipSizes, writeRuntimeSnapshot } from '@snowb/export-core/compositor-wasm';
import { encodeAtlasPage } from 'atlas-output-pipeline';
import { getExportProjectData } from 'src/store/legend';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import { createTextureCompressor } from 'texture-compressor';

import { atlasEncoders } from '../../../../atlasEncoders';

import { getFontSnapshot } from './sharedFontFamily';

export interface GeneratedRuntimeFile {
  name: string;
  data: Uint8Array;
}

/** Build from the packed editor state. The caller saves all files as one generation. */
export async function generateRuntimeFont(
  onProgress: (stage: string, done: number, total: number) => void
): Promise<GeneratedRuntimeFile[]> {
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
  onProgress(`Preparing texture encoders for ${atlases.length} atlas pages`, 1, 4);
  const encoders = atlasEncoders(await createTextureCompressor());
  const files: GeneratedRuntimeFile[] = [
    { name: 'font.mbf', data: font.main },
    ...font.sides.map(({ id, data }) => ({ name: `font-${id}.mbf`, data }))
  ];
  for (const [page, atlas] of atlases.entries()) {
    const pageLabel = `Atlas ${page + 1}/${atlases.length} (${atlas.width} × ${atlas.height} px)`;
    const stem = page === 0 ? 'font' : `font-${page}`;
    let completed = 0;
    const encoded = await encodeAtlasPage(
      { width: atlas.width, height: atlas.height, pixels: atlasPixels[page], marginsApplied: true },
      encoders,
      false,
      (step) => {
        completed++;
        onProgress(`${pageLabel}: ${step.toUpperCase()} ready`, 1 + ((page + completed / 3) / atlases.length) * 2, 4);
      }
    );
    files.push(
      { name: `${stem}.png`, data: encoded.png },
      { name: `${stem}.dxt5`, data: encoded.dxt5.data },
      { name: `${stem}.etc2`, data: encoded.etc2.data }
    );
  }
  return files;
}

import { CompositeGlyphEffect, type RuntimeGlyph, type RuntimeLayer } from '@snowb/export-core';
import { getFontMipSizes, writeRuntimeFontWithRust } from '@snowb/export-core/compositor-wasm';
import { encodeAtlasPage } from 'atlas-output-pipeline';
import { getExportProjectData } from 'src/store/legend';
import { getAtlasPageByLetter } from 'src/store/legend/glyphGroups';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import { createTextureCompressor } from 'texture-compressor';

import { atlasEncoders } from '../../../../atlasEncoders';

import { getFontSnapshot } from './sharedFontFamily';

const RUNTIME_EFFECTS = {
  [CompositeGlyphEffect.Fill]: 'fill',
  [CompositeGlyphEffect.Stroke]: 'outline',
  [CompositeGlyphEffect.Shadow]: 'shadow',
  [CompositeGlyphEffect.InnerShadow]: 'innerShadow',
  [CompositeGlyphEffect.Image]: 'image'
} as const;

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
  const { levels, atlases, atlasPixels, kerningByFirst } = await getFontSnapshot(project, sizes, groups);
  const sideCount = atlases.length - 1;
  if (sideCount > 64) throw new Error('A runtime font supports at most 64 side atlases.');
  const pages = getAtlasPageByLetter(groups);
  const glyphCount = levels[0].glyphList.length;
  if (levels.some((level) => level.glyphList.length !== glyphCount))
    throw new Error('Glyph count changed between size levels.');
  const glyphs: RuntimeGlyph[] = levels[0].glyphList.map((first, index) => {
    const characters = Array.from(first.letter);
    if (characters.length !== 1)
      throw new Error(`Runtime font requires one Unicode character per glyph: ${first.letter}`);
    const binaryId = pages.get(first.letter) ?? 0;
    return {
      codePoint: first.letter.codePointAt(0)!,
      binaryId,
      levels: levels.map((level) => {
        const glyph = level.glyphList[index];
        if (!glyph || glyph.letter !== first.letter) throw new Error('Glyph order changed between size levels.');
        const metric = level.runtimeMetrics?.get(glyph.letter);
        if (!metric) throw new Error('Missing runtime glyph metrics');
        const { advance, xOffset, yOffset } = metric;
        const layers: RuntimeLayer[] =
          (glyph.effects
            ? Array.from(glyph.effects, ([effect, effectLayers]) =>
                effectLayers.map((layer) => ({
                  kind: RUNTIME_EFFECTS[effect],
                  x: layer.x,
                  y: layer.y,
                  width: layer.width,
                  height: layer.height,
                  xOffset: layer.xOffset,
                  yOffset: layer.yOffset
                }))
              ).flat()
            : undefined) ??
          (glyph.width && glyph.height
            ? [
                {
                  kind: 'fill' as const,
                  x: glyph.x,
                  y: glyph.y,
                  width: glyph.width,
                  height: glyph.height,
                  xOffset: 0,
                  yOffset: 0
                }
              ]
            : []);
        return { advance, xOffset, yOffset, layers };
      }),
      kerning: kerningByFirst.get(first.letter.codePointAt(0)!) ?? []
    };
  });
  const font = await writeRuntimeFontWithRust(
    {
      name: project.name,
      composit,
      baseSize: size,
      minSize: sizeRange[0],
      maxSize: sizeRange[1],
      lineHeights: levels.map((level) => Math.round(level.outputFont?.lineHeight ?? 0)),
      sideBinaryIds: Array.from({ length: sideCount }, (_, index) => index + 1),
      glyphs
    },
    levels.map((level) => level.layout.padding)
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

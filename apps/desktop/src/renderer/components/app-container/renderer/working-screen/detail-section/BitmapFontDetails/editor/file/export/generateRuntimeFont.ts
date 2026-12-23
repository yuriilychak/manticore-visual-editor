import {
  CompositeGlyphEffect,
  getMipSizes,
  getRuntimeKerningWithRust,
  type RuntimeGlyph,
  type RuntimeLayer
} from '@snowb/export-core';
import { calculateRuntimeGlyphMetrics, writeRuntimeFontWithRust } from '@snowb/export-core/compositor-wasm';
import { getExportProjectData } from 'src/store/legend';
import { getAtlasPageByLetter } from 'src/store/legend/glyphGroups';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import { createTextureCompressor } from 'texture-compressor';

import { extendRuntimeLayer } from './extendRuntimeLayer';
import { getSharedFontFamily } from './sharedFontFamily';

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
  for (const glyph of project.glyphList) {
    if (glyph.width > 0 && glyph.height > 0 && !project.packCanvases?.[glyph.page])
      throw new Error(`Glyph ${glyph.letter} has no packed atlas page. Reopen the editor and check its preview.`);
  }
  const { size, sizeRange, composit } = styleStore$.outputFont.get();
  const groups = projectStore$.glyphGroups.get();
  const sizes = getMipSizes(size, sizeRange[0], sizeRange[1]);
  onProgress(`Building font atlases for ${sizes.length} font sizes`, 0, 4);
  const { levels, atlases } = await getSharedFontFamily(project, sizes, groups);
  const sideCount = atlases.length - 1;
  if (sideCount > 64) throw new Error('A runtime font supports at most 64 side atlases.');
  const pages = getAtlasPageByLetter(groups);
  const baseIndex = sizes.indexOf(size);
  const kerningByFirst = await getRuntimeKerningWithRust(levels[baseIndex]);
  const glyphCount = levels[0].glyphList.length;
  if (levels.some((level) => level.glyphList.length !== glyphCount))
    throw new Error('Glyph count changed between size levels.');
  const metrics = await calculateRuntimeGlyphMetrics(
    levels.flatMap((level) => level.glyphList.map((glyph) => ({ level, glyph })))
  );
  const glyphs: RuntimeGlyph[] = levels[0].glyphList.map((first, index) => {
    const characters = Array.from(first.letter);
    if (characters.length !== 1)
      throw new Error(`Runtime font requires one Unicode character per glyph: ${first.letter}`);
    const binaryId = pages.get(first.letter) ?? 0;
    return {
      codePoint: first.letter.codePointAt(0)!,
      binaryId,
      levels: levels.map((level, levelIndex) => {
        const glyph = level.glyphList[index];
        if (!glyph || glyph.letter !== first.letter) throw new Error('Glyph order changed between size levels.');
        const { advance, xOffset, yOffset } = metrics[levelIndex * glyphCount + index];
        const layers: RuntimeLayer[] =
          (glyph.effects
            ? Array.from(glyph.effects, ([effect, effectLayers]) =>
                effectLayers.map((layer) => ({
                  kind: RUNTIME_EFFECTS[effect],
                  x: layer.x,
                  y: layer.y,
                  width: layer.width,
                  height: layer.height,
                  xOffset: xOffset + layer.xOffset,
                  yOffset: yOffset + layer.yOffset
                }))
              ).flat()
            : undefined) ??
          (glyph.width && glyph.height
            ? [
                {
                  kind: 'fill' as const,
                  x: glyph.x + level.layout.padding,
                  y: glyph.y + level.layout.padding,
                  width: glyph.width,
                  height: glyph.height,
                  xOffset,
                  yOffset
                }
              ]
            : []);
        return { advance, xOffset: 0, yOffset: 0, layers: layers.map(extendRuntimeLayer) };
      }),
      kerning: kerningByFirst.get(first.letter.codePointAt(0)!) ?? []
    };
  });
  const font = await writeRuntimeFontWithRust({
    name: project.name,
    composit,
    baseSize: size,
    minSize: sizeRange[0],
    maxSize: sizeRange[1],
    lineHeights: levels.map((level) => Math.round(level.outputFont?.lineHeight ?? 0)),
    sideBinaryIds: Array.from({ length: sideCount }, (_, index) => index + 1),
    glyphs
  });
  onProgress(`Preparing texture encoders for ${atlases.length} atlas pages`, 1, 4);
  const compressor = await createTextureCompressor();
  const files: GeneratedRuntimeFile[] = [
    { name: 'font.mbf', data: font.main },
    ...font.sides.map(({ id, data }) => ({ name: `font-${id}.mbf`, data }))
  ];
  for (const [page, atlas] of atlases.entries()) {
      const pageLabel = `Atlas ${page + 1}/${atlases.length} (${atlas.width} × ${atlas.height} px)`;
      const pageProgress = (step: number) => 1 + ((page + step / 4) / atlases.length) * 2;
      onProgress(`${pageLabel}: reading pixels`, pageProgress(0), 4);
      const canvas = new OffscreenCanvas(Math.max(4, atlas.width), Math.max(4, atlas.height));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not read the generated font atlas.');
      context.drawImage(atlas, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const stem = page === 0 ? 'font' : `font-${page}`;
      onProgress(`${pageLabel}: encoding PNG`, pageProgress(2), 4);
      files.push({
        name: `${stem}.png`,
        data: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
      });
      const rgba = new Uint8Array(pixels.data);
      for (const [formatIndex, format] of (['dxt5', 'etc2'] as const).entries()) {
        onProgress(`${pageLabel}: compressing ${format.toUpperCase()}`, pageProgress(2 + formatIndex), 4);
        const result = await compressor.compress(format, { pixels: rgba, width: canvas.width, height: canvas.height });
        files.push({ name: `${stem}.${format}`, data: result.data });
      }
      onProgress(`${pageLabel}: complete`, 1 + ((page + 1) / atlases.length) * 2, 4);
  }
  return files;
}

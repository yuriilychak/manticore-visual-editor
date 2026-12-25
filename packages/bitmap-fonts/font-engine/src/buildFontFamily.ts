import type { ExportProjectData } from '@snowb/export-core';
import { createBasicGlyphBinary, joinPreviewLevels } from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import type { GlyphLayerCache } from '@snowb/project-core';

import { buildCompositAtlases } from './buildCompositAtlases';
import type { CanvasSource, GenerationInput } from './contracts';
import { scaleGlyphEffectStyle } from './imageGlyphEffects';
import { type ImageMipSource, renderMipLevel } from './renderMipLevel';
import type { Resources } from './resources';

// A level record is immutable. Rejoin only when a contributing mip changed.
async function assembleGlyphBinaries(
  { imagePreviews, textPreviews, ...family }: Awaited<ReturnType<typeof buildCompositAtlases>>,
  joined: Resources['joined']
) {
  const imageBinaries: Array<[string, Uint8Array]> = [];
  const textBinaries: Array<[string, Uint8Array]> = [];
  const basic = new Uint8Array(4);
  // The joiner accepts a shared source with ID zero and assigns the character's scalar ID.
  let emptyText: Uint8Array | undefined;
  let emptyImage: Uint8Array | undefined;
  for (const [index, glyph] of family.levels[0].glyphList.entries()) {
    const image = glyph.type === 'image';
    const previews = image ? imagePreviews : textPreviews;
    const records: Uint8Array[] = [];
    for (const [level, data] of family.levels.entries()) {
      const current = data.glyphList[index];
      if (current?.letter !== glyph.letter || current.type !== glyph.type)
        throw new Error('Glyph identity changed between sizes');
      let record = previews[level].get(glyph.letter);
      if (!record) {
        if (current.width && current.height)
          throw new Error(`Missing retained glyph for ${glyph.letter} at level ${level}`);
        if (image) record = emptyImage ??= await createBasicGlyphBinary(0, basic);
        else
          record = emptyText ??= await createCompositeGlyphFromSettings(
            0,
            [{ basic, gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array(4) }] } }],
            'textMask'
          );
      }
      records.push(record);
    }
    const previous = joined.get(records[0]);
    const binary =
      previous?.letter === glyph.letter &&
      previous.records.length === records.length &&
      records.every((record, i) => record === previous.records[i])
        ? previous.binary
        : await joinPreviewLevels(glyph.letter, records);
    joined.set(records[0], { letter: glyph.letter, records, binary });
    (image ? imageBinaries : textBinaries).push([glyph.letter, binary]);
  }
  return { ...family, imageBinaries, textBinaries };
}

export async function buildFontFamily(
  projectData: ExportProjectData,
  sizes: number[],
  input: GenerationInput,
  resources: Resources,
  restored: GlyphLayerCache | null,
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> },
  onProgress?: (stage: string, done: number, total: number) => void
): Promise<Awaited<ReturnType<GlyphLayerCache['restore']>> | Awaited<ReturnType<typeof assembleGlyphBinaries>>> {
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size;
  const { groups, style, images } = input;
  const baked = !input.output.composit;
  if (restored?.canReuse(sizes, projectData, groups, baked)) {
    onProgress?.('Restoring saved font atlas', 0, 1);
    return restored.restore(projectData, groups, baked);
  }
  // Rebuild a missing or stale snapshot from editable sources.
  const renderedLevels: ExportProjectData[] = [];
  for (const [index, size] of sizes.entries()) {
    onProgress?.(`Preparing font size ${size} px (${index + 1}/${sizes.length})`, index, sizes.length + 1);
    if (size === baseSize) {
      renderedLevels.push(projectData);
      continue;
    }
    const ratio = size / baseSize;
    const levelStyle = await scaleGlyphEffectStyle(style, ratio);
    const levelImages = new Map<string, ImageMipSource>();
    await Promise.all(
      images.map(async (glyph) => {
        if (!glyph.rawSource) return;
        onProgress?.(`Rendering image effects for ${size} px: ${glyph.letter}`, index, sizes.length + 1);
        levelImages.set(
          glyph.letter,
          await resources.imagePreview(glyph.rawSource, glyph.effectFlags, levelStyle, glyph.scale * ratio)
        );
      })
    );
    onProgress?.(`Rendering and packing glyphs at ${size} px (${index + 1}/${sizes.length})`, index, sizes.length + 1);
    renderedLevels.push(await renderMipLevel(projectData, size, input, levelImages));
  }
  onProgress?.(`Combining ${sizes.length} font sizes into atlas pages`, sizes.length, sizes.length + 1);
  return assembleGlyphBinaries(
    await buildCompositAtlases(renderedLevels, groups, baseSize, resources, input, baked, reuse),
    resources.joined
  );
}

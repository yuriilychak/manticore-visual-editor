import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { scaleImageEffectStyle } from 'src/store/legend/imageGlyphEffects';
import { renderImageGlyphEffectsAsync } from 'src/store/legend/imageGlyphWorker';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource } from 'src/store/legend/types';

import { buildCompositAtlases } from './buildCompositAtlases';
import {
  buildCachedFontFamily,
  hasInvalidSavedCompositePlacements,
  isUsableGlyphLayerCache,
  packedAtlasKey,
  takeRestoredGlyphLayerCache
} from './glyphLayerCache';
import { type ImageMipSource, renderMipLevel } from './renderMipLevel';

export async function buildFontFamily(
  projectData: ExportProjectData,
  sizes: number[],
  groups: GlyphGroup[] = projectStore$.glyphGroups.get(),
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> },
  onProgress?: (stage: string, done: number, total: number) => void
): Promise<Awaited<ReturnType<typeof buildCachedFontFamily>> | Awaited<ReturnType<typeof buildCompositAtlases>>> {
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size;
  const restored = takeRestoredGlyphLayerCache();
  const baked = !styleStore$.outputFont.composit.get();
  if (
    isUsableGlyphLayerCache(restored, sizes, projectData) &&
    restored.packed?.key === packedAtlasKey(projectData, groups, baked) &&
    (baked || !hasInvalidSavedCompositePlacements(restored))
  ) {
    onProgress?.('Restoring saved font atlas', 0, 1);
    return buildCachedFontFamily(restored, projectData, groups, baked);
  }
  // Older projects can rebuild missing or stale snapshots in the editor.
  const renderedLevels: ExportProjectData[] = [];
  const images = getGlyphList(projectStore$.current.text.get()).filter((glyph) => glyph.type === 'image');
  const style = styleStore$.style.get();
  for (const [index, size] of sizes.entries()) {
    onProgress?.(`Preparing font size ${size} px (${index + 1}/${sizes.length})`, index, sizes.length + 1);
    if (size === baseSize) {
      renderedLevels.push(projectData);
      continue;
    }
    const ratio = size / baseSize;
    const levelStyle = scaleImageEffectStyle(style, ratio);
    const levelImages = new Map<string, ImageMipSource>();
    for (const glyph of images) {
      if (!glyph.rawSource) continue;
      onProgress?.(`Rendering image effects for ${size} px: ${glyph.letter}`, index, sizes.length + 1);
      levelImages.set(
        glyph.letter,
        await renderImageGlyphEffectsAsync(glyph.rawSource, glyph.effectFlags, levelStyle, glyph.scale * ratio)
      );
    }
    onProgress?.(`Rendering and packing glyphs at ${size} px (${index + 1}/${sizes.length})`, index, sizes.length + 1);
    renderedLevels.push(await renderMipLevel(projectData, size, levelImages));
  }
  onProgress?.(`Combining ${sizes.length} font sizes into atlas pages`, sizes.length, sizes.length + 1);
  return buildCompositAtlases(renderedLevels, groups, baseSize, !styleStore$.outputFont.composit.get(), reuse);
}

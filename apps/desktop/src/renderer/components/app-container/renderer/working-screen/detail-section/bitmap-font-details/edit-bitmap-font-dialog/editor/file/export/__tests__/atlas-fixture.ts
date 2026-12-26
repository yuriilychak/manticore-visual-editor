import { jest } from '@jest/globals';
import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { AtlasReuse } from '@snowb/font-engine';
import { CompositeAtlasBuilder } from '@snowb/font-engine/CompositeAtlasBuilder';
import { MipAtlasBuilder } from '@snowb/font-engine/MipAtlasBuilder';
import { FontResources } from '@snowb/font-engine/resources';
import type { RetainedPreview } from '@snowb/font-engine/types';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packing-actions';
import { getGlyphList } from 'src/store/legend/glyph-store';
import { getPatternImage } from 'src/store/legend/stores/style-setter-factory';
import { styleStore$ } from 'src/store/legend/stores/style-store';

const RESOURCES = new FontResources((target) => getPatternImage(target));
export const getImageGlyphPreview = jest.fn<typeof RESOURCES.imagePreview>();
export function buildCompositAtlases(
  levels: ExportProjectData[],
  groups: GlyphGroup[],
  size: number,
  baked = false,
  reuse?: AtlasReuse
) {
  return new CompositeAtlasBuilder(
    { ...RESOURCES, imagePreview: getImageGlyphPreview },
    {
      groups,
      style: styleStore$.style.get(),
      images: getGlyphList('').filter((g) => g.type === 'image'),
      renderConfig: (group, scale, style) => toGlyphRenderConfig(createStyleConfig(group, scale, style))
    }
  ).build(levels, size, baked, reuse);
}
export function combineRetainedAtlases(
  levels: ExportProjectData[],
  groups: GlyphGroup[],
  previews: Map<string, RetainedPreview>[],
  reuse?: AtlasReuse
) {
  const positioned = levels.map(({ glyphList }, level) => {
    const entries = new Map<number, RetainedPreview>();
    glyphList.forEach(({ letter }, index) => {
      const preview = previews[level]?.get(letter);
      if (preview) entries.set(index, preview);
    });
    return entries;
  });
  return new MipAtlasBuilder(RESOURCES.pages, groups).build(levels, positioned, reuse);
}

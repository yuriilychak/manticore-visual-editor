import { jest } from '@jest/globals';
import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import { buildCompositAtlases as build } from '@snowb/font-engine/buildCompositAtlases';
import { combineRetainedAtlases as combine } from '@snowb/font-engine/combineMipAtlases';
import { createResources } from '@snowb/font-engine/resources';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';

const RESOURCES = createResources((target) => getPatternImage(target));
export const getImageGlyphPreview = jest.fn<typeof RESOURCES.imagePreview>();
export function buildCompositAtlases(
  levels: ExportProjectData[],
  groups: GlyphGroup[],
  size: number,
  baked = false,
  reuse?: Parameters<typeof build>[6]
) {
  return build(
    levels,
    groups,
    size,
    { ...RESOURCES, imagePreview: getImageGlyphPreview },
    {
      style: styleStore$.style.get(),
      images: getGlyphList('').filter((g) => g.type === 'image'),
      renderConfig: (group, scale, style) => toGlyphRenderConfig(createStyleConfig(group, scale, style))
    },
    baked,
    reuse
  );
}
export function combineRetainedAtlases(
  levels: ExportProjectData[],
  groups: GlyphGroup[],
  previews: Parameters<typeof combine>[2],
  reuse?: Parameters<typeof combine>[4]
) {
  return combine(levels, groups, previews, RESOURCES.pages, reuse);
}

import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { GenerationInput } from '@snowb/font-engine';
import { createStyleConfig, renderGlyphGroups, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';

export function generationInput(project: ExportProjectData, sizes: number[], groups: GlyphGroup[]): GenerationInput {
  const style = styleStore$.style.get();
  return {
    project,
    sizes,
    groups,
    projectId: projectStore$.current.id.get(),
    style,
    output: styleStore$.outputFont.get(),
    get images() {
      return getGlyphList(projectStore$.current.text.get()).filter((glyph) => glyph.type === 'image');
    },
    measure: (scale) => renderGlyphGroups(scale),
    renderConfig: (group, scale, style) => toGlyphRenderConfig(createStyleConfig(group, scale, style))
  };
}

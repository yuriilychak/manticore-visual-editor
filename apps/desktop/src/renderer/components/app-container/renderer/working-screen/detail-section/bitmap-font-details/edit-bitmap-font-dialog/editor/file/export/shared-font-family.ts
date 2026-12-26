import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { GenerationInput } from '@snowb/font-engine';
import { createStyleConfig, renderGlyphGroups, toGlyphRenderConfig } from 'src/store/legend/actions/packing-actions';
import { getGlyphList } from 'src/store/legend/glyph-store';
import { projectStore$ } from 'src/store/legend/project-store';
import { styleStore$ } from 'src/store/legend/stores/style-store';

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

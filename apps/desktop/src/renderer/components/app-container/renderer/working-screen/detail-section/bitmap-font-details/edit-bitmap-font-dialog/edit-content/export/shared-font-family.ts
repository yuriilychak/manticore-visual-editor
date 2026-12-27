import { createStyleConfig, renderGlyphGroups, toGlyphRenderConfig } from '@bitmap-font/store/actions/packing-actions';
import { getGlyphList } from '@bitmap-font/store/glyph-store';
import { projectStore$ } from '@bitmap-font/store/project-store';
import { styleStore$ } from '@bitmap-font/store/style-store';
import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { GenerationInput } from '@snowb/font-engine';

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

import { createStyleConfig, renderGlyphGroups, toGlyphRenderConfig } from '@bitmap-font/store/actions/packing-actions';
import { getGlyphList } from '@bitmap-font/store/glyph-store';
import { projectStore$ } from '@bitmap-font/store/project-store';
import { styleStore$ } from '@bitmap-font/store/style-store';
import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { GenerationInput as EngineGenerationInput, StyleData } from '@snowb/font-engine';

export class GenerationInput implements EngineGenerationInput {
  readonly project: ExportProjectData;
  readonly sizes: number[];
  readonly groups: GlyphGroup[];
  readonly projectId = projectStore$.current.id.get();
  readonly style = styleStore$.style.get();
  readonly output = styleStore$.outputFont.get();

  constructor(project: ExportProjectData, sizes: number[], groups: GlyphGroup[]) {
    this.project = project;
    this.sizes = sizes;
    this.groups = groups;
  }

  // Resolve image glyphs lazily so each read sees the current sources.
  get images() {
    return getGlyphList(projectStore$.current.text.get()).filter((glyph) => glyph.type === 'image');
  }

  measure(scale: number) {
    return renderGlyphGroups(scale);
  }

  renderConfig(group: GlyphGroup | undefined, scale: number, style: StyleData) {
    return toGlyphRenderConfig(createStyleConfig(group, scale, style));
  }
}

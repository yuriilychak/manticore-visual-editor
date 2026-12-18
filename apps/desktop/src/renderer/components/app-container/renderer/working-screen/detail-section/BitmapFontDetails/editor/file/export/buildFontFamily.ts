import type { ExportProjectData } from '@snowb/export-core'
import type { GlyphGroup } from 'src/store/legend/glyphGroups'
import { getGlyphList } from 'src/store/legend/glyphStore'
import { projectStore$ } from 'src/store/legend/projectStore'

import { combineMipAtlases } from './combineMipAtlases'
import { renderMipLevel } from './renderMipLevel'

export async function buildFontFamily(projectData: ExportProjectData, sizes: number[], groups: GlyphGroup[] = projectStore$.glyphGroups.get()) {
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size
  const renderedLevels: ExportProjectData[] = []
  for (const size of sizes) {
    renderedLevels.push(size === baseSize ? projectData : await renderMipLevel(projectData, size))
  }
  const imageSources = new Map(getGlyphList(projectStore$.current.text.get())
    .flatMap((glyph) => glyph.type === 'image' && glyph.source
      ? [[glyph.letter, glyph.source] as const]
      : []))
  return combineMipAtlases(renderedLevels, groups, imageSources)
}

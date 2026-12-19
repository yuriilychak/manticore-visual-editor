import type { ExportProjectData } from '@snowb/export-core'
import type { GlyphGroup } from 'src/store/legend/glyphGroups'
import { getGlyphList } from 'src/store/legend/glyphStore'
import { scaleImageEffectStyle } from 'src/store/legend/imageGlyphEffects'
import { renderImageGlyphEffectsAsync } from 'src/store/legend/imageGlyphWorker'
import { projectStore$ } from 'src/store/legend/projectStore'
import { styleStore$ } from 'src/store/legend/stores/styleStore'
import type { CanvasSource } from 'src/store/legend/types'

import { combineMipAtlases } from './combineMipAtlases'
import { buildCompositAtlases } from './buildCompositAtlases'
import { type ImageMipSource, renderMipLevel } from './renderMipLevel'

export async function buildFontFamily(projectData: ExportProjectData, sizes: number[], groups: GlyphGroup[] = projectStore$.glyphGroups.get(), reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }) {
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size
  const renderedLevels: ExportProjectData[] = []
  const imageSources: Map<string, CanvasSource>[] = []
  const images = getGlyphList(projectStore$.current.text.get()).filter((glyph) => glyph.type === 'image')
  const style = styleStore$.style.get()
  for (const size of sizes) {
    if (size === baseSize) {
      renderedLevels.push(projectData)
      imageSources.push(new Map(images.flatMap((glyph) => glyph.source ? [[glyph.letter, glyph.source] as const] : [])))
      continue
    }
    const ratio = size / baseSize
    const levelStyle = scaleImageEffectStyle(style, ratio)
    const levelImages = new Map<string, ImageMipSource>()
    for (const glyph of images) {
      if (!glyph.rawSource) continue
      levelImages.set(glyph.letter, await renderImageGlyphEffectsAsync(glyph.rawSource, glyph.effectFlags, levelStyle, glyph.scale * ratio))
    }
    renderedLevels.push(await renderMipLevel(projectData, size, levelImages))
    imageSources.push(new Map(Array.from(levelImages, ([letter, source]) => [letter, source.canvas])))
  }
  return styleStore$.outputFont.composit.get()
    ? buildCompositAtlases(renderedLevels, groups, baseSize)
    : combineMipAtlases(renderedLevels, groups, imageSources, reuse)
}

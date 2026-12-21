import type { ExportProjectData } from '@snowb/export-core'
import type { GlyphGroup } from 'src/store/legend/glyphGroups'
import { getGlyphList } from 'src/store/legend/glyphStore'
import { scaleImageEffectStyle } from 'src/store/legend/imageGlyphEffects'
import { renderImageGlyphEffectsAsync } from 'src/store/legend/imageGlyphWorker'
import { projectStore$ } from 'src/store/legend/projectStore'
import { styleStore$ } from 'src/store/legend/stores/styleStore'
import type { CanvasSource } from 'src/store/legend/types'

import { buildCompositAtlases } from './buildCompositAtlases'
import { combineMipAtlases } from './combineMipAtlases'
import { type ImageMipSource, renderMipLevel } from './renderMipLevel'

export async function buildFontFamily(projectData: ExportProjectData, sizes: number[], groups: GlyphGroup[] = projectStore$.glyphGroups.get(), reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }, onProgress?: (stage: string, done: number, total: number) => void) {
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size
  const renderedLevels: ExportProjectData[] = []
  const imageSources: Map<string, CanvasSource>[] = []
  const images = getGlyphList(projectStore$.current.text.get()).filter((glyph) => glyph.type === 'image')
  const style = styleStore$.style.get()
  for (const [index, size] of sizes.entries()) {
    onProgress?.(`Preparing font size ${size} px (${index + 1}/${sizes.length})`, index, sizes.length + 1)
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
      onProgress?.(`Rendering image effects for ${size} px: ${glyph.letter}`, index, sizes.length + 1)
      levelImages.set(glyph.letter, await renderImageGlyphEffectsAsync(glyph.rawSource, glyph.effectFlags, levelStyle, glyph.scale * ratio))
    }
    onProgress?.(`Rendering and packing glyphs at ${size} px (${index + 1}/${sizes.length})`, index, sizes.length + 1)
    renderedLevels.push(await renderMipLevel(projectData, size, levelImages))
    imageSources.push(new Map(Array.from(levelImages, ([letter, source]) => [letter, source.canvas])))
  }
  onProgress?.(`Combining ${sizes.length} font sizes into atlas pages`, sizes.length, sizes.length + 1)
  return styleStore$.outputFont.composit.get()
    ? buildCompositAtlases(renderedLevels.map((level) => ({ ...level, glyphPixelSources: undefined })), groups, baseSize)
    : combineMipAtlases(renderedLevels, groups, imageSources, reuse)
}

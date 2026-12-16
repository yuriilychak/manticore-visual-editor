import type { ExportProjectData } from '@snowb/export-core'
import { combineMipAtlases } from './combineMipAtlases'
import { renderMipLevel } from './renderMipLevel'

export async function buildFontFamily(projectData: ExportProjectData, sizes: number[]) {
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size
  const renderedLevels: ExportProjectData[] = []
  for (const size of sizes) {
    renderedLevels.push(size === baseSize ? projectData : await renderMipLevel(projectData, size))
  }
  return combineMipAtlases(renderedLevels)
}

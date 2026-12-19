import { saveAs } from 'file-saver'
import JSZip from 'jszip'
import {
  getPageFileName,
  getMipSizes,
  toBmfInfo,
  type BitmapFontFamily,
  type ConfigItem,
  type ExportOptions,
  type ExportProjectData,
} from '@snowb/export-core'
import { buildFontFamily } from './buildFontFamily'
import { styleStore$ } from 'src/store/legend/stores/styleStore'


export default async function exportFile(
  projectData: ExportProjectData,
  config: ConfigItem,
  fontName: string,
  fileName: string,
  options?: ExportOptions,
): Promise<void> {
  const zip = new JSZip()
  const { name } = projectData
  const saveFileName = fileName || name
  const baseSize = projectData.outputFont?.size ?? projectData.style.font.size
  const [minSize, maxSize] = projectData.outputFont?.sizeRange ?? [baseSize, baseSize]
  const sizes = getMipSizes(baseSize, minSize, maxSize)
  const family: BitmapFontFamily = {
    version: 1,
    baseSize,
    selection: 'nearest-logarithmic',
    atlas: `${saveFileName}.png`,
    levels: [],
  }

  const { levels, atlasNames } = await buildFontFamily(projectData, sizes)
  family.atlas = getPageFileName(saveFileName, 0, levels[0].layout.page)
  if (styleStore$.outputFont.composit.get()) {
    zip.file(`${saveFileName}.composit.json`, JSON.stringify({
      version: 1,
      mode: 'composit',
      font: fontName,
      baseSize,
      globalAdjustMetric: projectData.globalAdjustMetric,
      pages: atlasNames.map((name, page) => ({ name, file: getPageFileName(saveFileName, page, atlasNames.length) })),
      levels: levels.map((level, index) => ({
        size: sizes[index],
        lineHeight: level.outputFont?.lineHeight,
        baseline: Math.max(0, level.style.font.alphabetic - level.style.font.top),
        glyphs: level.glyphList.map((glyph) => ({
          letter: glyph.letter,
          fontWidth: glyph.fontWidth,
          width: glyph.width,
          height: glyph.height,
          trimOffsetLeft: glyph.trimOffsetLeft,
          trimOffsetTop: glyph.trimOffsetTop,
          groupYOffset: glyph.groupYOffset,
          adjustMetric: glyph.adjustMetric,
          kerning: glyph.kerning,
          layers: glyph.layers ?? [],
        })),
      })),
    }, null, 2))
    await addPngPages(zip, levels[0].packCanvases, levels[0].layout, saveFileName)
    saveAs(await zip.generateAsync({ type: 'blob' }), `${saveFileName}.zip`)
    return
  }
  let includePng = false

  for (const [index, size] of sizes.entries()) {
    const levelName = sizes.length === 1 ? saveFileName : `${saveFileName}-${size}px`
    const levelProject = levels[index]
    const bmfont = toBmfInfo(levelProject, fontName, saveFileName)

    if (config.getFiles) {
      const filesResult = config.getFiles({
        project: levelProject,
        bmfont,
        fontName,
        fileName: levelName,
        options,
      })
      filesResult.files.forEach((file) => zip.file(file.name, file.content))
      includePng ||= filesResult.includePng === true
    } else if (config.getContent) {
      zip.file(`${levelName}.${config.ext}`, config.getContent(bmfont, options))
      includePng ||= config.includePng !== false
    }
    family.levels.push({ size, lineHeight: bmfont.common.lineHeight, file: `${levelName}.${config.ext}` })
  }

  if (includePng) {
    await addPngPages(zip, levels[0].packCanvases, levels[0].layout, saveFileName)
  }

  if (family.levels.length > 1) {
    zip.file(`${saveFileName}.font-family.json`, JSON.stringify(family, null, 2))
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' })
  saveAs(zipBlob, `${saveFileName}.zip`)
}

async function addPngPages(
  zip: JSZip,
  packCanvases: Array<HTMLCanvasElement | OffscreenCanvas> | null,
  layout: ExportProjectData['layout'],
  saveFileName: string,
): Promise<void> {
  if (!packCanvases) return

  const pagePromises: Promise<void>[] = []

  for (let pageIndex = 0; pageIndex < layout.page; pageIndex++) {
    const sourceCanvas = packCanvases[pageIndex]
    if (!sourceCanvas) continue
    const exportWidth = layout.packWidth ?? sourceCanvas.width
    const exportHeight = layout.packHeight ?? sourceCanvas.height
    pagePromises.push((async () => {
      const exportCanvas = new OffscreenCanvas(exportWidth, exportHeight)
      const context = exportCanvas.getContext('2d')
      if (!context) throw new Error('Could not prepare bitmap font atlas page for export')
      context.drawImage(sourceCanvas, 0, 0)
      const blob = await exportCanvas.convertToBlob({ type: 'image/png' })
      zip.file(getPageFileName(saveFileName, pageIndex, layout.page), blob)
    })())
  }

  await Promise.all(pagePromises)
}

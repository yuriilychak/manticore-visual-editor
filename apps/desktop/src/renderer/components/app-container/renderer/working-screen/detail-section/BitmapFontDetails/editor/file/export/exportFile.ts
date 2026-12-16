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

  const { levels } = await buildFontFamily(projectData, sizes)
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

function addPngPages(
  zip: JSZip,
  packCanvases: HTMLCanvasElement[] | null,
  layout: ExportProjectData['layout'],
  saveFileName: string,
): Promise<void> {
  if (!packCanvases) return Promise.resolve()

  const pagePromises: Promise<void>[] = []

  for (let pageIndex = 0; pageIndex < layout.page; pageIndex++) {
    const sourceCanvas = packCanvases[pageIndex]
    if (!sourceCanvas) continue

    const pagePromise = new Promise<void>((resolve, reject) => {
      sourceCanvas.toBlob((blob) => {
        if (blob) {
          const pageName = getPageFileName(saveFileName, pageIndex, layout.page)
          zip.file(pageName, blob)
          resolve()
        } else {
          reject(
            new Error(`[Export] Failed to create blob for page ${pageIndex}`),
          )
        }
      })
    })

    pagePromises.push(pagePromise)
  }

  return pagePromises.length
    ? Promise.all(pagePromises).then(() => {})
    : Promise.resolve()
}

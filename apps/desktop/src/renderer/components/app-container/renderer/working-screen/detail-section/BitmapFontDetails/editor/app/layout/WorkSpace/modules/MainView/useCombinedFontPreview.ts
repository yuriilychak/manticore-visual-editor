import { getMipSizes, type ExportProjectData } from '@snowb/export-core'
import { useEffect, useState } from 'react'
import { buildFontFamily } from 'src/file/export/buildFontFamily'
import { getExportProjectData, useIsPacking, useOutputFont, usePackCanvases, usePackFailed } from 'src/store/legend'

export interface CombinedFontPreview {
  atlas: HTMLCanvasElement
  levels: ExportProjectData[]
  sizes: number[]
}

export function useCombinedFontPreview(): { font: CombinedFontPreview | null; error: string | null } {
  const { size, sizeRange } = useOutputFont()
  const packCanvases = usePackCanvases()
  const isPacking = useIsPacking()
  const packFailed = usePackFailed()
  const [font, setFont] = useState<CombinedFontPreview | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isPacking || packFailed || packCanvases.length === 0) {
      setFont(null)
      return
    }
    let cancelled = false
    setFont(null)
    setError(null)
    const sizes = getMipSizes(size, sizeRange[0], sizeRange[1])
    try {
      const project = getExportProjectData()
      void buildFontFamily(project, sizes).then((result) => {
        if (!cancelled) setFont({ ...result, sizes })
      }).catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      })
    } catch (reason) {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
    }
    return () => { cancelled = true }
  }, [isPacking, packFailed, packCanvases, size, sizeRange[0], sizeRange[1]])

  return { font, error }
}

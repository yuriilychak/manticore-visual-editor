import { getMipSizes, type ExportProjectData } from '@snowb/export-core'
import { useEffect, useState } from 'react'
import { buildFontFamily } from 'src/file/export/buildFontFamily'
import { getExportProjectData, useGlyphGroups, useIsPacking, useIsRenderingGlyphs, useOutputFont, usePackCanvases, usePackFailed } from 'src/store/legend'
import type { CanvasSource } from 'src/store/legend/types'

export interface CombinedFontPreview {
  atlas: CanvasSource
  atlases: CanvasSource[]
  atlasNames: string[]
  levels: ExportProjectData[]
  sizes: number[]
}

export function useCombinedFontPreview(): { font: CombinedFontPreview | null; error: string | null } {
  const { size, sizeRange } = useOutputFont()
  const packCanvases = usePackCanvases()
  const isPacking = useIsPacking()
  const isRenderingGlyphs = useIsRenderingGlyphs()
  const packFailed = usePackFailed()
  const groups = useGlyphGroups()
  const [font, setFont] = useState<CombinedFontPreview | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isPacking || isRenderingGlyphs || packFailed || packCanvases.length === 0) {
      setFont(null)
      setError(null)
      return
    }
    let cancelled = false
    setFont(null)
    setError(null)
    const sizes = getMipSizes(size, sizeRange[0], sizeRange[1])
    try {
      const project = getExportProjectData()
      void buildFontFamily(project, sizes, groups).then((result) => {
        if (!cancelled) setFont({ ...result, sizes })
      }).catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      })
    } catch (reason) {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
    }
    return () => { cancelled = true }
  }, [isPacking, isRenderingGlyphs, packFailed, packCanvases, groups, size, sizeRange[0], sizeRange[1]])

  return { font, error }
}

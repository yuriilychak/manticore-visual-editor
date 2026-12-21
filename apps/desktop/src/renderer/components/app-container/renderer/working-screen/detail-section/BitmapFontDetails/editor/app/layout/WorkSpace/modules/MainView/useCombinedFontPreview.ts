import { getMipSizes, type CompositeGlyphEffect, type ExportProjectData } from '@snowb/export-core'
import { useEffect, useRef, useState } from 'react'
import { buildFontFamily } from 'src/file/export/buildFontFamily'
import { getExportProjectData, useCurrentProject, useGlyphGroups, useIsPacking, useIsRenderingGlyphs, useOutputFont, usePackCanvases, usePackFailed } from 'src/store/legend'
import { getAtlasNames } from 'src/store/legend/glyphGroups'
import type { CanvasSource } from 'src/store/legend/types'

export interface CombinedFontPreview {
  atlas: CanvasSource
  atlases: CanvasSource[]
  atlasNames: string[]
  tints: ReadonlyMap<CompositeGlyphEffect, ReadonlyMap<number, string>>
  levels: ExportProjectData[]
  sizes: number[]
}

export function useCombinedFontPreview(): { font: CombinedFontPreview | null; error: string | null } {
  const { size, sizeRange, composit } = useOutputFont()
  const packCanvases = usePackCanvases()
  const isPacking = useIsPacking()
  const isRenderingGlyphs = useIsRenderingGlyphs()
  const packFailed = usePackFailed()
  const groups = useGlyphGroups()
  const projectId = useCurrentProject().id
  const [font, setFont] = useState<CombinedFontPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const previousBuild = useRef<{ projectId: number; composit: boolean; font: CombinedFontPreview; baseCanvases: CanvasSource[]; sizes: number[] } | null>(null)

  useEffect(() => {
    if (isPacking || isRenderingGlyphs) {
      if (previousBuild.current?.projectId !== projectId) setFont(null)
      return
    }
    if (packFailed || packCanvases.length === 0) {
      setFont(null)
      setError(null)
      previousBuild.current = null
      return
    }
    let cancelled = false
    setError(null)
    const sizes = getMipSizes(size, sizeRange[0], sizeRange[1])
    const names = getAtlasNames(groups)
    const previous = previousBuild.current
    const canReuse = previous?.projectId === projectId && previous.composit === composit &&
      previous.baseCanvases.length === names.length &&
      packCanvases.length === names.length &&
      previous.font.atlasNames.length === names.length &&
      names.every((name, index) => name === previous.font.atlasNames[index]) &&
      sizes.length === previous.sizes.length && sizes.every((value, index) => value === previous.sizes[index])
    const unchangedPages = new Set<number>()
    if (canReuse) {
      packCanvases.forEach((canvas, index) => {
        if (canvas === previous.baseCanvases[index]) unchangedPages.add(index)
      })
    } else {
      setFont(null)
    }
    try {
      const project = getExportProjectData()
      void buildFontFamily(project, sizes, groups, canReuse ? { atlases: previous.font.atlases, pages: unchangedPages } : undefined).then((result) => {
        if (!cancelled) {
          const nextFont = { ...result, sizes }
          previousBuild.current = { projectId, composit, font: nextFont, baseCanvases: packCanvases, sizes }
          setFont(nextFont)
        }
      }).catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      })
    } catch (reason) {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
    }
    return () => { cancelled = true }
  }, [isPacking, isRenderingGlyphs, packFailed, packCanvases, groups, projectId, composit, size, sizeRange[0], sizeRange[1]])

  return { font, error }
}

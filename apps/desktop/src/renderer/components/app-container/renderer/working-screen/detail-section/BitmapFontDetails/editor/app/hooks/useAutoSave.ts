import { observe } from '@legendapp/state'
import { useCallback, useEffect, useRef } from 'react'
import {
  glyphStore$,
  isInitializing,
  layoutStore$,
  projectStore$,
  styleStore$,
  uiStore$,
} from 'src/store/legend'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import { saveLegendWorkspace } from 'src/utils/persistence'
import { encode } from 'src/file/conversion'
import { serializeProject } from 'src/store/legend'
import type { Project } from 'src/store'

const DEBOUNCE_MS = 3000

/**
 * Hook to automatically save workspace to IndexedDB via debounced store observation.
 * Primary mechanism: store changes trigger a 3s debounced save.
 * Fallback: beforeunload and visibilitychange events for edge cases.
 */
export function useAutoSave(onSave?: (data: Uint8Array) => Promise<void>): () => Promise<void> {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSavingRef = useRef(false)

  const persist = useCallback(async (strict = false) => {
    if (
      glyphStore$.packing.isPacking.get() ||
      uiStore$.ui.packFailed.get() ||
      layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE
    ) {
      if (strict) {
        throw new Error(
          layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE
            ? `Atlas exceeds ${MAX_ATLAS_SIZE} × ${MAX_ATLAS_SIZE} px. Split the font by glyphs or effects before saving.`
            : 'Wait for atlas packing to complete successfully before saving.',
        )
      }
      return
    }
    if (onSave) {
      await onSave(encode(serializeProject() as unknown as Project))
      return
    }
    await saveLegendWorkspace()
  }, [onSave])

  useEffect(() => {
    const debouncedSave = () => {
      if (isInitializing()) return
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(async () => {
        if (isSavingRef.current || isInitializing()) return
        isSavingRef.current = true
        try {
          await persist()
        } finally {
          isSavingRef.current = false
        }
      }, DEBOUNCE_MS)
    }

    const disposers = [
      observe(styleStore$, debouncedSave),
      observe(layoutStore$, debouncedSave),
      observe(glyphStore$, debouncedSave),
      observe(projectStore$, debouncedSave),
    ]

    const handleBeforeUnload = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      void persist()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (timerRef.current) clearTimeout(timerRef.current)
        void persist()
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      disposers.forEach((d) => d())
      window.removeEventListener('beforeunload', handleBeforeUnload)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [persist])

  return useCallback(() => persist(true), [persist])
}

export default useAutoSave

import { observe } from '@legendapp/state'
import { useEffect, useRef } from 'react'
import {
  glyphStore$,
  isInitializing,
  layoutStore$,
  projectStore$,
  styleStore$,
} from 'src/store/legend'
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
export function useAutoSave(): void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSavingRef = useRef(false)

  useEffect(() => {
    const persist = async () => {
      if (window.parent !== window) {
        const data = encode(serializeProject() as unknown as Project)
        window.parent.postMessage({ type: 'manticore:bitmap-font-save', data }, '*')
        return
      }
      await saveLegendWorkspace()
    }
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
    const handleSaveRequest = (event: MessageEvent) => {
      if (event.source === window.parent && event.data?.type === 'manticore:bitmap-font-save-request') void persist()
    }
    if (window.parent !== window) window.addEventListener('message', handleSaveRequest)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      disposers.forEach((d) => d())
      window.removeEventListener('beforeunload', handleBeforeUnload)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('message', handleSaveRequest)
    }
  }, [])
}

export default useAutoSave

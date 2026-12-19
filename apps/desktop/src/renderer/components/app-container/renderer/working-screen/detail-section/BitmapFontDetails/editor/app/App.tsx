import type { BitmapFontImageAsset } from '@manticore/project'
import { FontCache } from '@snowb/browser-core'
import { extractTtfFromTtc, isTtcFile } from '@snowb/font-core/ttc'
import { SnackbarProvider } from 'notistack'
import { forwardRef, useCallback, useEffect, useImperativeHandle } from 'react'
import conversion from 'src/file/conversion'
import { encode } from 'src/file/conversion'
import type { Project } from 'src/store'
import {
  addFont,
  cleanupListeners,
  glyphStore$,
  initializeProject,
  initLegendState,
  initPackingEngine,
  isInitializing,
  layoutStore$,
  packStyle,
  resetStyleStore,
  serializeProject,
  setInitializing,
  setupAutoRunListeners,
  uiStore$,
} from 'src/store/legend'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import type { DecodedProject } from 'src/store/legend/persistence'
import { deserializeProject, initializeImageGlyphSources } from 'src/store/legend/persistence'
import { loadGradientPresets } from 'src/store/legend/stores/gradientPresetStore'
import { loadWorkspaceToLegendState } from 'src/utils/persistence'

import CssBaseline from '@mui/material/CssBaseline'
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles'

import DynamicTitle from './components/DynamicTitle'
import Wrap from './layout/Wrap'
import theme from './theme'

export type EmbeddedBitmapFontProject = {
  name: string
  fonts: Array<{ id: number; name: string; buffer: ArrayBuffer }>
  data: ArrayBuffer | null
}

export type BitmapFontAppHandle = { save: () => Promise<void> }

type AppProps = {
  embeddedProject: EmbeddedBitmapFontProject | null
  isLoading?: boolean
  loadingLabel?: string
  onReady?: () => void
  onSave?: (data: Uint8Array, images?: BitmapFontImageAsset[]) => Promise<void>
  waitingForProject?: boolean
}

const App = forwardRef<BitmapFontAppHandle, AppProps>(function App({ embeddedProject, isLoading, loadingLabel, onReady, onSave, waitingForProject }, ref): React.JSX.Element {
  const save = useCallback(async () => {
    if (!onSave) throw new Error('Bitmap font saving is unavailable.')
    if (isInitializing() || glyphStore$.packing.isPacking.get() ||
        glyphStore$.packing.isRenderingGlyphs.get() || uiStore$.ui.packFailed.get() ||
        layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE) {
      throw new Error('Wait for atlas packing to finish before saving.')
    }
    const project = serializeProject()
    const images = project.glyphImages.flatMap((glyph) =>
      glyph.buffer && glyph.buffer.length > 0
        ? [{ fileName: glyph.fileName || 'image', buffer: glyph.buffer }]
        : [],
    )
    await onSave(encode(project as unknown as Project), images)
  }, [onSave])
  useImperativeHandle(ref, () => ({ save }), [save])

  useEffect(() => {
    if (waitingForProject) return
    let cancelled = false

    // Initialize store asynchronously
    const init = async () => {
      if (cancelled) return
      initLegendState()
      loadGradientPresets()
      try {
        if (embeddedProject) {
          const { name, fonts, data } = embeddedProject
          if (cancelled) return
          await initializeProject({ name, deferPack: true })
          if (cancelled) return
          FontCache.instance.clear()
          resetStyleStore()
          if (data) {
            const decoded = conversion(data) as DecodedProject
            if (decoded.style?.font) decoded.style.font.fonts = []
            await deserializeProject(decoded)
            if (cancelled) return
            await initializeImageGlyphSources()
          }
          if (cancelled) return
          for (const { id, name: fontName, buffer } of fonts) {
            if (cancelled) return
            try {
              const fontBuffer = isTtcFile(buffer) ? extractTtfFromTtc(buffer, 0) : buffer
              await addFont(fontBuffer, { name: fontName, index: id })
            } catch (error) {
              console.error('[App] Failed to load bitmap font source:', error)
            }
          }
          if (cancelled) return
          await packStyle()
          if (cancelled) return
          setupAutoRunListeners()
          setInitializing(false)
          onReady?.()
          return
        }
        // Try to restore from IndexedDB
        const loaded = await loadWorkspaceToLegendState()

        if (cancelled) return

        if (!loaded) {
          // No saved data, initialize default project
          await initializeProject()
        } else {
          // Restored project needs packing before listeners
          initPackingEngine()
          await packStyle()
          setupAutoRunListeners()
        }
      } catch (error) {
        if (cancelled) return
        console.error('[App] Failed to initialize store:', error)
        // Even if loading fails, create a new project
        try {
          await initializeProject()
          if (!cancelled) onReady?.()
        } catch (fallbackError) {
          console.error(
            '[App] Failed to create fallback project:',
            fallbackError,
          )
        }
      }
    }

    // A queued start lets StrictMode discard its first effect before changing the shared store.
    void Promise.resolve().then(init)

    return () => {
      cancelled = true
      cleanupListeners()
    }
  }, [embeddedProject, onReady, waitingForProject])

  return (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <SnackbarProvider
          anchorOrigin={{
            horizontal: 'center',
            vertical: 'top',
          }}
        >
          {!embeddedProject && !waitingForProject && <DynamicTitle />}
          <Wrap embedded={Boolean(embeddedProject || waitingForProject)} isLoading={isLoading} loadingLabel={loadingLabel} renderEditor={!waitingForProject} />
        </SnackbarProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  )
})

export default App

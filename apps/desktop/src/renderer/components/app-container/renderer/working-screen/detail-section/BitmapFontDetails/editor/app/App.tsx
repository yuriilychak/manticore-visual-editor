import CssBaseline from '@mui/material/CssBaseline'
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles'
import { SnackbarProvider } from 'notistack'
import { forwardRef, useEffect, useImperativeHandle } from 'react'
import {
  addFont,
  cleanupListeners,
  initLegendState,
  initPackingEngine,
  initializeProject,
  packStyle,
  setupAutoRunListeners,
} from 'src/store/legend'
import { loadGradientPresets } from 'src/store/legend/stores/gradientPresetStore'
import { loadWorkspaceToLegendState } from 'src/utils/persistence'
import conversion from 'src/file/conversion'
import { deserializeProject } from 'src/store/legend/persistence'
import type { DecodedProject } from 'src/store/legend/persistence'

import DynamicTitle from './components/DynamicTitle'
import useAutoSave from './hooks/useAutoSave'
import Wrap from './layout/Wrap'
import theme from './theme'

export type EmbeddedBitmapFontProject = {
  name: string
  fonts: Array<{ name: string; buffer: ArrayBuffer }>
  data: ArrayBuffer | null
}

export type BitmapFontAppHandle = { save: () => Promise<void> }

type AppProps = {
  embeddedProject?: EmbeddedBitmapFontProject
  onSave?: (data: Uint8Array) => Promise<void>
}

const App = forwardRef<BitmapFontAppHandle, AppProps>(function App({ embeddedProject, onSave }, ref): React.JSX.Element {
  // Auto-save workspace on page unload
  const save = useAutoSave(onSave)
  useImperativeHandle(ref, () => ({ save }), [save])

  useEffect(() => {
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
          await initializeProject({ name })
          if (data) await deserializeProject(conversion(data) as DecodedProject)
          for (const { buffer } of fonts) {
            try {
              await addFont(buffer)
            } catch (error) {
              console.error('[App] Failed to load bitmap font source:', error)
            }
          }
          await packStyle()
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
  }, [embeddedProject])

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
          {!embeddedProject && <DynamicTitle />}
          <Wrap embedded={Boolean(embeddedProject)} onSave={embeddedProject ? save : undefined} />
        </SnackbarProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  )
})

export default App

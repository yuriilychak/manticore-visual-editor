import CssBaseline from '@mui/material/CssBaseline'
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles'
import { SnackbarProvider } from 'notistack'
import { useEffect } from 'react'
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

function App(): React.JSX.Element {
  // Auto-save workspace on page unload
  useAutoSave()

  useEffect(() => {
    let cancelled = false
    let resolveEmbeddedFonts: ((value: { name: string; fonts: Array<{ name: string; buffer: ArrayBuffer }>; data: ArrayBuffer | null }) => void) | undefined
    const embeddedFonts = new Promise<{ name: string; fonts: Array<{ name: string; buffer: ArrayBuffer }>; data: ArrayBuffer | null }>((resolve) => {
      resolveEmbeddedFonts = resolve
    })
    const receiveFonts = (event: MessageEvent) => {
      if (event.source !== window.parent || event.data?.type !== 'manticore:bitmap-fonts') return
      resolveEmbeddedFonts?.(event.data)
    }
    if (window.parent !== window) window.addEventListener('message', receiveFonts)

    // Initialize Legend State
    initLegendState()
    loadGradientPresets()

    // Initialize store asynchronously
    const init = async () => {
      try {
        if (window.parent !== window) {
          const { name, fonts, data } = await embeddedFonts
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

    init()

    return () => {
      cancelled = true
      window.removeEventListener('message', receiveFonts)
      cleanupListeners()
    }
  }, [])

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
          <DynamicTitle />
          <Wrap />
        </SnackbarProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  )
}

export default App

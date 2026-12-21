import type { BitmapFontImageAsset } from '@manticore/project';
import { FontCache } from '@snowb/browser-core';
import { getMipSizes } from '@snowb/export-core';
import { extractTtfFromTtc, isTtcFile } from '@snowb/font-core/ttc';
import { SnackbarProvider } from 'notistack';
import { forwardRef, useCallback, useEffect, useImperativeHandle } from 'react';
import conversion from 'src/file/conversion';
import { encode } from 'src/file/conversion';
import { buildFontFamily } from 'src/file/export/buildFontFamily';
import { type GeneratedRuntimeFile, generateRuntimeFont } from 'src/file/export/generateRuntimeFont';
import {
  captureGlyphLayerCache,
  setRestoredGlyphLayerCache,
  type StoredGlyphLayerCache
} from 'src/file/export/glyphLayerCache';
import {
  addFont,
  cleanupListeners,
  getExportProjectData,
  getPackCanvases,
  glyphStore$,
  initializeProject,
  initLegendState,
  initPackingEngine,
  isInitializing,
  layoutStore$,
  packStyle,
  projectStore$,
  resetStyleStore,
  serializeProject,
  setInitializing,
  setupAutoRunListeners,
  uiStore$
} from 'src/store/legend';
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits';
import { applyAllDrafts } from 'src/store/legend/pendingDrafts';
import type { DecodedProject } from 'src/store/legend/persistence';
import { deserializeProject, initializeImageGlyphSources } from 'src/store/legend/persistence';
import { loadGradientPresets } from 'src/store/legend/stores/gradientPresetStore';
import { loadWorkspaceToLegendState } from 'src/utils/persistence';

import CssBaseline from '@mui/material/CssBaseline';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';

import DynamicTitle from './components/DynamicTitle';
import Wrap from './layout/Wrap';
import { normalizeFontSource } from './normalizeFontSource';
import theme from './theme';

export type EmbeddedBitmapFontProject = {
  name: string;
  fonts: Array<{ id: number; name: string; buffer: ArrayBuffer }>;
  data: ArrayBuffer | null;
};

export type BitmapFontAppHandle = {
  save: () => Promise<void>;
  generate: (onProgress: (stage: string, done: number, total: number) => void) => Promise<GeneratedRuntimeFile[]>;
  applyAll: () => void;
};

type AppProps = {
  embeddedProject: EmbeddedBitmapFontProject | null;
  isLoading?: boolean;
  loadingLabel?: string;
  onReady?: () => void;
  onError?: (error: Error) => void;
  onLoadingStage?: (stage: string) => void;
  onSave?: (data: Uint8Array, images?: BitmapFontImageAsset[]) => Promise<void>;
  strictFonts?: boolean;
  waitingForProject?: boolean;
};

const App = forwardRef<BitmapFontAppHandle, AppProps>(function App(
  {
    embeddedProject,
    isLoading,
    loadingLabel,
    onReady,
    onError,
    onLoadingStage,
    onSave,
    strictFonts,
    waitingForProject
  },
  ref
): React.JSX.Element {
  const save = useCallback(async () => {
    if (!onSave) throw new Error('Bitmap font saving is unavailable.');
    if (
      isInitializing() ||
      glyphStore$.packing.isPacking.get() ||
      glyphStore$.packing.isRenderingGlyphs.get() ||
      uiStore$.ui.packFailed.get() ||
      layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE
    ) {
      throw new Error('Wait for atlas packing to finish before saving.');
    }
    const project = serializeProject();
    const exported = getExportProjectData();
    const { size, sizeRange } = exported.outputFont!;
    const sizes = getMipSizes(size, sizeRange![0], sizeRange![1]);
    const family = await buildFontFamily(exported, sizes, projectStore$.glyphGroups.get());
    project.extensions.glyphLayerCache = captureGlyphLayerCache(family, sizes);
    const images = project.glyphImages.flatMap((glyph) =>
      glyph.buffer && glyph.buffer.length > 0 ? [{ fileName: glyph.fileName || 'image', buffer: glyph.buffer }] : []
    );
    await onSave(encode(project), images);
  }, [onSave]);
  useImperativeHandle(ref, () => ({ save, generate: generateRuntimeFont, applyAll: applyAllDrafts }), [save]);

  useEffect(() => {
    if (waitingForProject) return;
    let cancelled = false;

    // Initialize store asynchronously
    const init = async () => {
      if (cancelled) return;
      setRestoredGlyphLayerCache(null);
      initLegendState();
      loadGradientPresets();
      try {
        if (embeddedProject) {
          let savedLayerCache: StoredGlyphLayerCache | null = null;
          const { name, fonts, data } = embeddedProject;
          if (cancelled) return;
          await initializeProject({ name, deferPack: true });
          if (cancelled) return;
          FontCache.instance.clear();
          resetStyleStore();
          if (data) {
            if (strictFonts) onLoadingStage?.('Restoring saved font settings and glyphs');
            const decoded = conversion(data) as DecodedProject;
            savedLayerCache = decoded.extensions?.glyphLayerCache ?? null;
            if (decoded.style?.font) decoded.style.font.fonts = [];
            await deserializeProject(decoded);
            if (cancelled) return;
            await initializeImageGlyphSources();
          }
          if (cancelled) return;
          for (const [index, { id, name: fontName, buffer }] of fonts.entries()) {
            if (cancelled) return;
            if (strictFonts) onLoadingStage?.(`Loading font source ${index + 1}/${fonts.length}: ${fontName}`);
            try {
              const normalized = normalizeFontSource(buffer);
              const fontBuffer = isTtcFile(normalized) ? extractTtfFromTtc(normalized, 0) : normalized;
              await addFont(fontBuffer, { name: fontName, index: id });
            } catch (error) {
              console.error(`[App] Failed to load bitmap font source ${fontName}:`, error);
              if (strictFonts) {
                onError?.(
                  new Error(
                    `Could not load font "${fontName}": ${error instanceof Error ? error.message : String(error)}`
                  )
                );
                return;
              }
            }
          }
          if (cancelled) return;
          setRestoredGlyphLayerCache(savedLayerCache);
          const previousPackVersion = glyphStore$.packing.packCanvasesVersion.get();
          if (strictFonts) onLoadingStage?.('Rendering glyphs and packing the source atlas');
          await packStyle();
          if (cancelled) return;
          if (strictFonts) {
            onLoadingStage?.('Waiting for source atlas pages to finish packing');
            const deadline = Date.now() + 120_000;
            while (
              glyphStore$.packing.packCanvasesVersion.get() <= previousPackVersion ||
              glyphStore$.packing.isPacking.get() ||
              glyphStore$.packing.isRenderingGlyphs.get()
            ) {
              if (cancelled) return;
              if (uiStore$.ui.packFailed.get()) throw new Error('Bitmap font atlas packing failed.');
              if (Date.now() > deadline) throw new Error('Timed out waiting for bitmap font atlas packing.');
              await new Promise((resolve) => window.setTimeout(resolve, 50));
            }
            if (uiStore$.ui.packFailed.get() || getPackCanvases().length === 0)
              throw new Error('Bitmap font atlas packing failed.');
          }
          if (cancelled) return;
          setupAutoRunListeners();
          setInitializing(false);
          onReady?.();
          return;
        }
        // Try to restore from IndexedDB
        const loaded = await loadWorkspaceToLegendState();

        if (cancelled) return;

        if (!loaded) {
          // No saved data, initialize default project
          await initializeProject();
        } else {
          // Restored project needs packing before listeners
          initPackingEngine();
          await packStyle();
          setupAutoRunListeners();
        }
      } catch (error) {
        if (cancelled) return;
        console.error('[App] Failed to initialize store:', error);
        if (strictFonts) {
          onError?.(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        // Even if loading fails, create a new project
        try {
          await initializeProject();
          if (!cancelled) onReady?.();
        } catch (fallbackError) {
          console.error('[App] Failed to create fallback project:', fallbackError);
        }
      }
    };

    // A queued start lets StrictMode discard its first effect before changing the shared store.
    void Promise.resolve().then(init);

    return () => {
      cancelled = true;
      cleanupListeners();
    };
  }, [embeddedProject, onReady, onError, onLoadingStage, strictFonts, waitingForProject]);

  return (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <SnackbarProvider
          anchorOrigin={{
            horizontal: 'center',
            vertical: 'top'
          }}
        >
          {!embeddedProject && !waitingForProject && <DynamicTitle />}
          <Wrap
            embedded={Boolean(embeddedProject || waitingForProject)}
            isLoading={isLoading}
            loadingLabel={loadingLabel}
            renderEditor={!waitingForProject}
          />
        </SnackbarProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  );
});

export default App;

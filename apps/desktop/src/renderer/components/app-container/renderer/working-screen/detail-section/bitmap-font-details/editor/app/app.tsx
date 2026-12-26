import type { BitmapFontImageAsset } from '@manticore/project';
import type { StoredGlyphLayerCache } from '@snowb/project-core';
import { SnackbarProvider } from 'notistack';
import { forwardRef, useCallback, useEffect, useImperativeHandle } from 'react';
import { engine, mountEngine } from 'src/engine';
import { generateRuntimeFont } from 'src/file/export/generate-runtime-font';
import { generationInput } from 'src/file/export/shared-font-family';
import {
  addFont,
  cleanupListeners,
  getExportProjectData,
  glyphStore$,
  initializeProject,
  isInitializing,
  layoutStore$,
  packStyle,
  projectStore$,
  resetStyleStore,
  serializeProject,
  setInitializing,
  setupAutoRunListeners,
  styleStore$
} from 'src/store/legend';
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlas-limits';
import { applyAllDrafts } from 'src/store/legend/pending-drafts';
import type { DecodedProject } from 'src/store/legend/persistence';
import { deserializeProject, initializeImageGlyphSources } from 'src/store/legend/persistence';
import { loadGradientPresets } from 'src/store/legend/stores/gradient-preset-store';

import CssBaseline from '@mui/material/CssBaseline';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';

import Wrap from './layout/wrap';
import theme from './theme';

export type EmbeddedBitmapFontProject = {
  name: string;
  fonts: Array<{ id: number; name: string; buffer: ArrayBuffer }>;
  data: ArrayBuffer | null;
};

export type BitmapFontAppHandle = {
  save: () => Promise<void>;
  generate: typeof generateRuntimeFont;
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
      glyphStore$.packing.packFailed.get() ||
      layoutStore$.layout.packWidth.get() > MAX_ATLAS_SIZE
    ) {
      throw new Error('Wait for atlas packing to finish before saving.');
    }
    const project = serializeProject();
    const exported = getExportProjectData();
    const { size, sizeRange } = exported.outputFont!;
    const session = engine();
    const sizes = await session.mipSizes(size, sizeRange![0], sizeRange![1]);
    const groups = projectStore$.glyphGroups.get();
    const encoded = await session.project.save(project, generationInput(exported, sizes, groups));
    const images = project.glyphImages.flatMap((glyph) =>
      glyph.buffer && glyph.buffer.length > 0 ? [{ fileName: glyph.fileName || 'image', buffer: glyph.buffer }] : []
    );
    await onSave(encoded, images);
  }, [onSave]);
  useImperativeHandle(ref, () => ({ save, generate: generateRuntimeFont, applyAll: applyAllDrafts }), [save]);

  useEffect(() => {
    if (waitingForProject || !embeddedProject) return;
    const dispose = mountEngine();
    const session = engine();
    let cancelled = false;

    // Initialize store asynchronously
    const init = async () => {
      if (cancelled) return;

      loadGradientPresets();
      try {
        let savedLayerCache: StoredGlyphLayerCache | null = null;
        const { name, fonts, data } = embeddedProject;
        if (cancelled) return;
        await initializeProject({ name, deferPack: true });
        if (cancelled) return;

        resetStyleStore();
        if (data) {
          if (strictFonts) onLoadingStage?.('Restoring saved font settings and glyphs');
          const decoded = session.project.open(data) as DecodedProject;
          savedLayerCache = decoded.extensions?.glyphLayerCache ?? null;
          if (decoded.style?.font) decoded.style.font.fonts = [];
          await deserializeProject(decoded);
          if (cancelled) return;
          if (!strictFonts) await initializeImageGlyphSources();
        }
        if (cancelled) return;
        for (const [index, { id, name: fontName, buffer }] of fonts.entries()) {
          if (cancelled) return;
          if (strictFonts) onLoadingStage?.(`Loading font source ${index + 1}/${fonts.length}: ${fontName}`);
          try {
            await addFont(buffer, { name: fontName, index: id });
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
        if (strictFonts) {
          onLoadingStage?.('Restoring saved bitmap font atlas pages');
          const exported = getExportProjectData();
          const { size, sizeRange } = styleStore$.outputFont.get();
          const sizes = await session.mipSizes(size, sizeRange[0], sizeRange[1]);
          if (cancelled) return;
          await session.restore(savedLayerCache, generationInput(exported, sizes, projectStore$.glyphGroups.get()));
        } else {
          session.reset(savedLayerCache);
          await packStyle();
          if (cancelled) return;
          setupAutoRunListeners();
        }
        if (cancelled) return;
        setInitializing(false);
        onReady?.();
      } catch (error) {
        if (cancelled) return;
        console.error('[App] Failed to initialize store:', error);
        if (strictFonts || embeddedProject.data) {
          onError?.(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        // Only an unsaved project may start from a blank editor.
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
      dispose();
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
          <Wrap isLoading={isLoading} loadingLabel={loadingLabel} renderEditor={!waitingForProject && !strictFonts} />
        </SnackbarProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  );
});

export default App;

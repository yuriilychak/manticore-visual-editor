import { engine } from '@bitmap-font/engine';
import { generationInput } from '@bitmap-font/export/shared-font-family';
import {
  getExportProjectData,
  layoutStore$,
  setPackCanvases,
  setPackFailed,
  setPackingState,
  setPackSize,
  useCurrentProject,
  useGlyphDataVersion,
  useGlyphGroups,
  useIsRenderingGlyphs,
  useOutputFont,
  usePreviewRevision
} from '@bitmap-font/store';
import { getAtlasNames } from '@bitmap-font/store/glyph-groups';
import type { CanvasSource } from '@bitmap-font/store/types';
import type { CompositeGlyphEffect, ExportProjectData } from '@snowb/export-core';
import { useEffect, useRef, useState } from 'react';

export interface CombinedFontPreview {
  previewDirectory: Uint8Array;
  atlasPixels: Uint8Array[];
  atlas: CanvasSource;
  atlases: CanvasSource[];
  atlasNames: string[];
  tints: ReadonlyMap<CompositeGlyphEffect, ReadonlyMap<number, number>>;
  levels: ExportProjectData[];
  sizes: number[];
  selectIndex: (requested: number) => number;
}

export function useCombinedFontPreview(): { font: CombinedFontPreview | null; error: string | null } {
  const { size, sizeRange, composit } = useOutputFont();
  const [minSize, maxSize] = sizeRange;
  const revision = usePreviewRevision();
  const isRenderingGlyphs = useIsRenderingGlyphs();
  const groups = useGlyphGroups();
  const glyphDataVersion = useGlyphDataVersion();
  const projectId = useCurrentProject().id;
  const [font, setFont] = useState<CombinedFontPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const previousBuild = useRef<{
    projectId: number;
    composit: boolean;
    font: CombinedFontPreview;
    sizes: number[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const update = (apply: () => void) =>
      queueMicrotask(() => {
        if (!cancelled) apply();
      });
    if (isRenderingGlyphs) {
      if (previousBuild.current?.projectId !== projectId) update(() => setFont(null));
      return () => {
        cancelled = true;
      };
    }
    if (!revision) {
      update(() => {
        setFont(null);
        setError(null);
      });
      previousBuild.current = null;
      return () => {
        cancelled = true;
      };
    }
    setPackingState(true);
    setPackFailed(false);
    update(() => setError(null));
    const build = async () => {
      const session = engine();
      const { sizes, selectIndex } = await session.mipPlan(size, minSize, maxSize);
      if (cancelled) return;
      const names = getAtlasNames(groups);
      const previous = previousBuild.current;
      const canReuse =
        previous?.projectId === projectId &&
        previous.composit === composit &&
        previous.font.atlasNames.length === names.length &&
        names.every((name, index) => name === previous.font.atlasNames[index]) &&
        sizes.length === previous.sizes.length &&
        sizes.every((value, index) => value === previous.sizes[index]);
      if (!canReuse) update(() => setFont(null));
      // The page cache checks every retained record, crop and sprite ID before reuse.
      const project = getExportProjectData();
      const result = await session.generate(
        generationInput(project, sizes, groups),
        canReuse ? { atlases: previous.font.atlases, pages: new Set(names.keys()) } : undefined
      );
      if (cancelled) return;
      const nextFont = { ...result, sizes, selectIndex };
      previousBuild.current = { projectId, composit, font: nextFont, sizes };
      const largest = Math.max(...result.atlases.map((page) => page.width));
      layoutStore$.layout.page.set(result.atlases.length);
      setPackSize(largest, largest);
      setPackCanvases(result.atlases);
      setFont(nextFont);
    };
    void build()
      .catch((reason: unknown) => {
        if (cancelled) return;
        setPackFailed(true);
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setPackingState(false);
      });
    return () => {
      cancelled = true;
      setPackingState(false);
    };
  }, [revision, isRenderingGlyphs, groups, glyphDataVersion, projectId, composit, size, minSize, maxSize]);

  return { font, error };
}

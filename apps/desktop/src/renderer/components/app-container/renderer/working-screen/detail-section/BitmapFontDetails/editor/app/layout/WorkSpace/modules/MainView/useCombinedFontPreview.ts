import type { CompositeGlyphEffect, ExportProjectData } from '@snowb/export-core';
import { getFontMipPlan } from '@snowb/export-core/compositor-wasm';
import { useEffect, useRef, useState } from 'react';
import { getSharedFontFamily } from 'src/file/export/sharedFontFamily';
import {
  getExportProjectData,
  useCurrentProject,
  useGlyphDataVersion,
  useGlyphGroups,
  useIsPacking,
  useIsRenderingGlyphs,
  useOutputFont,
  usePackCanvases,
  usePackFailed
} from 'src/store/legend';
import { getAtlasNames } from 'src/store/legend/glyphGroups';
import type { CanvasSource } from 'src/store/legend/types';

export interface CombinedFontPreview {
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
  const packCanvases = usePackCanvases();
  const isPacking = useIsPacking();
  const isRenderingGlyphs = useIsRenderingGlyphs();
  const packFailed = usePackFailed();
  const groups = useGlyphGroups();
  const glyphDataVersion = useGlyphDataVersion();
  const projectId = useCurrentProject().id;
  const [font, setFont] = useState<CombinedFontPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const previousBuild = useRef<{
    projectId: number;
    composit: boolean;
    font: CombinedFontPreview;
    baseCanvases: CanvasSource[];
    sizes: number[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const update = (apply: () => void) =>
      queueMicrotask(() => {
        if (!cancelled) apply();
      });
    if (isPacking || isRenderingGlyphs) {
      if (previousBuild.current?.projectId !== projectId) update(() => setFont(null));
      return () => {
        cancelled = true;
      };
    }
    if (packFailed || packCanvases.length === 0) {
      update(() => {
        setFont(null);
        setError(null);
      });
      previousBuild.current = null;
      return () => {
        cancelled = true;
      };
    }
    update(() => setError(null));
    const build = async () => {
      const { sizes, selectIndex } = await getFontMipPlan(size, minSize, maxSize);
      if (cancelled) return;
      const names = getAtlasNames(groups);
      const previous = previousBuild.current;
      const canReuse =
        previous?.projectId === projectId &&
        previous.composit === composit &&
        previous.baseCanvases.length === names.length &&
        packCanvases.length === names.length &&
        previous.font.atlasNames.length === names.length &&
        names.every((name, index) => name === previous.font.atlasNames[index]) &&
        sizes.length === previous.sizes.length &&
        sizes.every((value, index) => value === previous.sizes[index]);
      const unchangedPages = new Set<number>();
      if (canReuse) {
        packCanvases.forEach((canvas, index) => {
          if (canvas === previous.baseCanvases[index]) unchangedPages.add(index);
        });
      } else {
        update(() => setFont(null));
      }
      const project = getExportProjectData();
      const result = await getSharedFontFamily(
        project,
        sizes,
        groups,
        canReuse ? { atlases: previous.font.atlases, pages: unchangedPages } : undefined
      );
      if (cancelled) return;
      const nextFont = { ...result, sizes, selectIndex };
      previousBuild.current = { projectId, composit, font: nextFont, baseCanvases: packCanvases, sizes };
      setFont(nextFont);
    };
    void build().catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => {
      cancelled = true;
    };
  }, [
    isPacking,
    isRenderingGlyphs,
    packFailed,
    packCanvases,
    groups,
    glyphDataVersion,
    projectId,
    composit,
    size,
    minSize,
    maxSize
  ]);

  return { font, error };
}

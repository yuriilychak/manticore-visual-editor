import type { ProjectTextureAtlasQuad } from '@manticore/project/types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AssetType } from '../../../../../../../types';
import { useProjectContent } from '../../../../project-structure-context';

import { type AtlasGenerationProgress } from './atlas-generation-progress-dialog';
import { AtlasPreviewBuilder } from './atlas-preview-builder';

type Preview = { projectPath: string; atlasId: number; quad: ProjectTextureAtlasQuad; url: string } | null;

export const useAtlasPreview = (atlasIds: readonly number[]) => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectContent();
  const active = useRef<AbortController | null>(null);
  const cancel = useCallback(() => active.current?.abort(), []);
  useEffect(() => cancel, [cancel, projectPath]);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview>(null);
  const [revision, setRevision] = useState(0);
  const [generationProgress, setGenerationProgress] = useState<AtlasGenerationProgress | null>(null);
  const previewAtlasId = atlasIds.at(-1) ?? 0;
  const generatableAtlases = useMemo(
    () =>
      atlasIds
        .map((atlasId) => {
          const imageIds: number[] = [];
          const pending = [atlasId];
          while (pending.length) {
            for (const childId of childrenIdsByParentId[pending.pop()!] ?? []) {
              if (contentById[childId]?.type === AssetType.Image) imageIds.push(childId);
              else pending.push(childId);
            }
          }
          return { atlasId, imageIds };
        })
        .filter(({ imageIds }) => imageIds.length),
    [atlasIds, childrenIdsByParentId, contentById]
  );
  useEffect(() => {
    if (!window.manticore?.loadTextureAtlas || !previewAtlasId) return;
    let active = true;
    let url: string | undefined;
    void window.manticore
      .loadTextureAtlas(projectPath, previewAtlasId)
      .then(({ image, quad }) => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([image], { type: 'image/png' }));
        setPreview({ projectPath, atlasId: previewAtlasId, quad, url });
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [previewAtlasId, projectPath, revision]);

  const updateProgress = useCallback(
    (atlasIndex: number, progress: number, localeKey: string, values?: Record<string, number>) => {
      setGenerationProgress({
        atlas: atlasIndex + 1,
        progress: ((atlasIndex + progress) / generatableAtlases.length) * 100,
        status: t(localeKey, values),
        total: generatableAtlases.length
      });
    },
    [generatableAtlases.length, t]
  );

  const generateAtlas = useCallback(
    async (atlasId: number, atlasIndex: number, imageIds: readonly number[], signal: AbortSignal) => {
      await new AtlasPreviewBuilder({
        atlasId,
        atlasIndex,
        imageIds,
        signal,
        projectPath,
        updateProgress
      }).build();
      if (atlasId === previewAtlasId) setRevision((current) => current + 1);
    },
    [previewAtlasId, projectPath, updateProgress]
  );

  const generate = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setApplying(true);
    setError('');
    setGenerationProgress({ atlas: 0, progress: 0, status: '', total: generatableAtlases.length });
    try {
      for (const [index, { atlasId, imageIds }] of generatableAtlases.entries())
        await generateAtlas(atlasId, index, imageIds, controller.signal);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not generate texture atlas.');
    } finally {
      active.current = null;
      setApplying(false);
      setGenerationProgress(null);
    }
  }, [generatableAtlases, generateAtlas]);

  return {
    applying,
    cancel,
    error,
    generate,
    generationProgress,
    generatableAtlases,
    preview: preview?.atlasId === previewAtlasId && preview.projectPath === projectPath ? preview : null
  };
};

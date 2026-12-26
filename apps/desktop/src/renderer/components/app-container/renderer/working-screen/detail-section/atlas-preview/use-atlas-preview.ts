import type { ProjectTextureAtlasQuad } from '@manticore/project/types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AssetType } from '../../../../../../../types';
import { useProjectStructure } from '../../../../project-structure-context';

import { type AtlasGenerationProgress } from './atlas-generation-progress-dialog';
import { AtlasPreviewBuilder } from './atlas-preview-builder';

type Preview = { atlasId: number; quad: ProjectTextureAtlasQuad; url: string } | null;

export const useAtlasPreview = (atlasIds: readonly number[]) => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview>(null);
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
  const replacePreview = useCallback(
    (nextPreview: Preview) =>
      setPreview((current) => {
        if (current?.url) URL.revokeObjectURL(current.url);
        return nextPreview;
      }),
    []
  );

  useEffect(
    () => () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    },
    [preview]
  );
  useEffect(() => {
    if (!window.manticore?.loadTextureAtlas || !previewAtlasId) return;
    void window.manticore
      .loadTextureAtlas(projectPath, previewAtlasId)
      .then(({ image, quad }) =>
        replacePreview({
          atlasId: previewAtlasId,
          quad,
          url: URL.createObjectURL(new Blob([image], { type: 'image/png' }))
        })
      )
      .catch(() => replacePreview(null));
  }, [previewAtlasId, projectPath, replacePreview]);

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
    async (atlasId: number, atlasIndex: number, imageIds: readonly number[]) => {
      await new AtlasPreviewBuilder({
        atlasId,
        atlasIndex,
        imageIds,
        projectPath,
        updateProgress
      }).build();
      if (atlasId === previewAtlasId && window.manticore?.loadTextureAtlas) {
        const { image, quad } = await window.manticore.loadTextureAtlas(projectPath, atlasId);
        replacePreview({ atlasId, quad, url: URL.createObjectURL(new Blob([image], { type: 'image/png' })) });
      }
    },
    [previewAtlasId, projectPath, replacePreview, updateProgress]
  );

  const generate = useCallback(async () => {
    setApplying(true);
    setError('');
    setGenerationProgress({ atlas: 0, progress: 0, status: '', total: generatableAtlases.length });
    try {
      for (const [index, { atlasId, imageIds }] of generatableAtlases.entries())
        await generateAtlas(atlasId, index, imageIds);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not generate texture atlas.');
    } finally {
      setApplying(false);
      setGenerationProgress(null);
    }
  }, [generatableAtlases, generateAtlas]);

  return {
    applying,
    error,
    generate,
    generationProgress,
    generatableAtlases,
    preview: preview?.atlasId === previewAtlasId ? preview : null
  };
};

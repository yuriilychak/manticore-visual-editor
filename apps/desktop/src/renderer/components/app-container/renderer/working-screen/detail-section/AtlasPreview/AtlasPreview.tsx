import type { ProjectTextureAtlasQuad } from '@manticore/project/types';
import { type FC, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Box, Button, Typography } from '@mui/material';

import { AssetType } from '../../../../../../../types';
import { useProjectStructure } from '../../../../ProjectStructureContext';
import { AtlasPreviewBuilder } from './AtlasPreviewBuilder';
import AtlasGenerationProgressDialog, { type AtlasGenerationProgress } from './AtlasGenerationProgressDialog';

type AtlasPreviewProps = { atlasIds: readonly number[] };
type Preview = { atlasId: number; quad: ProjectTextureAtlasQuad; url: string } | null;

const AtlasPreview: FC<AtlasPreviewProps> = ({ atlasIds }) => {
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
        .map((atlasId) => ({
          atlasId,
          imageIds: (childrenIdsByParentId[atlasId] ?? []).filter((id) => contentById[id]?.type === AssetType.Image)
        }))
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
      const { png, quad } = await new AtlasPreviewBuilder({
        atlasId,
        atlasIndex,
        imageIds,
        projectPath,
        updateProgress
      }).build();
      if (atlasId === previewAtlasId) replacePreview({ atlasId, quad, url: png.url });
      else URL.revokeObjectURL(png.url);
    },
    [previewAtlasId, projectPath, replacePreview, updateProgress]
  );

  const generate = useCallback(async () => {
    setApplying(true);
    setError('');
    setGenerationProgress({ atlas: 0, progress: 0, status: '', total: generatableAtlases.length });
    try {
      for (const [index, { atlasId, imageIds }] of generatableAtlases.entries()) {
        await generateAtlas(atlasId, index, imageIds);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not generate texture atlas.');
    } finally {
      setApplying(false);
      setGenerationProgress(null);
    }
  }, [generatableAtlases, generateAtlas]);

  const visiblePreview = preview?.atlasId === previewAtlasId ? preview : null;
  return (
    <Box
      aria-label={t('details.atlasPreview')}
      bgcolor="action.hover"
      display="flex"
      flexDirection="column"
      gap={1}
      minHeight={132}
      p={2}
      role="region"
    >
      <AtlasGenerationProgressDialog open={applying} progress={generationProgress} total={generatableAtlases.length} />
      <Box alignItems="center" display="flex" justifyContent="space-between">
        <Typography component="h3" variant="body2">
          {t('details.atlasPreview')}
        </Typography>
        <Button
          disabled={applying || !generatableAtlases.length}
          loading={applying}
          onClick={generate}
          size="small"
          variant="contained"
        >
          {t('common.generate')}
        </Button>
      </Box>
      {error && <Alert severity="warning">{error}</Alert>}
      {visiblePreview ? (
        <>
          <Box
            alt={t('details.atlasPreview')}
            component="img"
            maxHeight={384}
            maxWidth="100%"
            src={visiblePreview.url}
            sx={{ imageRendering: 'pixelated', objectFit: 'contain' }}
          />
          <Typography variant="body2">
            {t('details.atlasSize', { height: visiblePreview.quad.height, width: visiblePreview.quad.width })}
          </Typography>
          {visiblePreview.quad.outdated && <Alert severity="warning">{t('details.atlasOutdated')}</Alert>}
        </>
      ) : (
        <Typography color="text.secondary" variant="body2">
          {t('details.atlasPreviewUnavailable')}
        </Typography>
      )}
    </Box>
  );
};

export default AtlasPreview;

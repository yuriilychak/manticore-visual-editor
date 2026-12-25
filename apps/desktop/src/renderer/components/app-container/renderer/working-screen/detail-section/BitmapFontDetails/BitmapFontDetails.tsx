import type { BitmapFontGenerationStatus, BitmapFontImageAsset } from '@manticore/project';
import { AssetType, type ProjectContent } from '@manticore/project/types';
import { type FC, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import CloseIcon from '@mui/icons-material/Close';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Typography
} from '@mui/material';

import { useProjectStructure } from '../../../../ProjectStructureContext';

import { FolderBundleDetails } from '../FolderBundleDetails';

import BitmapFontApp, { type BitmapFontAppHandle, type EmbeddedBitmapFontProject } from './editor/app/App';

const BitmapFontDetails: FC<{ item: ProjectContent }> = ({ item }) => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorProject, setEditorProject] = useState<EmbeddedBitmapFontProject | null>(null);
  const [editorReady, setEditorReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [generationOpen, setGenerationOpen] = useState(false);
  const [generationStage, setGenerationStage] = useState('');
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationSeconds, setGenerationSeconds] = useState(0);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generationDone, setGenerationDone] = useState(false);
  const generationStarted = useRef(false);
  const generationStartedAt = useRef(0);
  const generationVersion = useRef(0);
  const [savedProject, setSavedProject] = useState<{
    id: number;
    projectPath: string;
    status: BitmapFontGenerationStatus;
  } | null>(null);
  const status = savedProject?.id === item.id && savedProject.projectPath === projectPath ? savedProject.status : null;
  const hasSavedProject = status?.hasProject === true;
  const isOutdated =
    status?.generatedVersion !== null &&
    status?.generatedVersion !== undefined &&
    status.generatedVersion !== status.projectVersion;
  const saveGeneration = useRef(0);
  const appRef = useRef<BitmapFontAppHandle>(null);

  useEffect(() => {
    if (!generationOpen || generationDone || generationError) return;
    const timer = window.setInterval(() => setGenerationSeconds(Math.floor((Date.now() - generationStartedAt.current) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [generationOpen, generationDone, generationError]);

  useEffect(() => {
    let cancelled = false;
    const generation = saveGeneration.current;
    setSavedProject(null);
    void window.manticore
      ?.loadBitmapFontStatus?.(projectPath, item.id)
      .then((status) => {
        if (!cancelled && generation === saveGeneration.current) setSavedProject({ id: item.id, projectPath, status });
      })
      .catch(() => {
        if (!cancelled && generation === saveGeneration.current) setSavedProject(null);
      });
    return () => {
      cancelled = true;
    };
  }, [item.id, projectPath]);

  useEffect(() => {
    if (!editorOpen && !generationOpen) return;
    let cancelled = false;
    setEditorReady(false);
    const loadEditor = async () => {
      const loadFontSource = window.manticore?.loadFontSource;
      const fontIds = (childrenIdsByParentId[item.id] ?? []).filter((id) => contentById[id]?.type === AssetType.Font);
      const [results, data] = await Promise.all([
        loadFontSource
          ? Promise.allSettled(
              fontIds.map(async (id) => ({
                id,
                name: contentById[id].name,
                buffer: await loadFontSource(projectPath, id)
              }))
            )
          : Promise.resolve([]),
        window.manticore?.loadBitmapFontData?.(projectPath, item.id) ?? Promise.resolve(null)
      ]);
      if (
        generationOpen &&
        (data === null ||
          (!loadFontSource && fontIds.length > 0) ||
          results.some((result) => result.status === 'rejected'))
      )
        throw new Error('Could not load the saved bitmap font and all its font sources.');
      const fonts = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
      if (!cancelled) setEditorProject({ name: item.name, fonts, data });
    };
    void loadEditor().catch((error: unknown) => {
      if (cancelled) return;
      if (generationOpen) setGenerationError(error instanceof Error ? error.message : String(error));
      else setSaveError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
      setEditorProject(null);
    };
  }, [childrenIdsByParentId, contentById, editorOpen, generationOpen, item.id, item.name, projectPath]);

  const saveEditor = useCallback(
    async (data: Uint8Array, images?: BitmapFontImageAsset[]) => {
      if (!window.manticore?.saveBitmapFontData) throw new Error('Bitmap font saving is unavailable.');
      if (images) await window.manticore.saveBitmapFontData(projectPath, item.id, data, images);
      else await window.manticore.saveBitmapFontData(projectPath, item.id, data);
      saveGeneration.current += 1;
      const status = await window.manticore.loadBitmapFontStatus?.(projectPath, item.id);
      if (status) setSavedProject({ id: item.id, projectPath, status });
    },
    [item.id, projectPath]
  );

  const reportEditorError = useCallback((error: Error) => setSaveError(error.message), []);
  const markEditorReady = useCallback(() => setEditorReady(true), []);

  const startGeneration = () => {
    if (!status?.hasProject) return;
    generationVersion.current = status.projectVersion;
    generationStarted.current = false;
    generationStartedAt.current = Date.now();
    setGenerationStage('Loading saved bitmap font');
    setGenerationProgress(0);
    setGenerationSeconds(0);
    setGenerationError(null);
    setGenerationDone(false);
    setGenerationOpen(true);
  };

  const runGeneration = useCallback(() => {
    if (generationStarted.current) return;
    generationStarted.current = true;
    void (async () => {
      try {
        if (!appRef.current || !window.manticore?.saveBitmapFontGeneration)
          throw new Error('Bitmap font generation is unavailable.');
        const { files, jobs } = await appRef.current.generate(item.id, (stage, done, total) => {
          setGenerationStage(stage);
          setGenerationProgress(Math.round((done / total) * 90));
        });
        let steps = 0;
        const nextStatus = await window.manticore.saveBitmapFontGeneration(
          projectPath,
          item.id,
          generationVersion.current,
          files,
          jobs,
          ({ name, step, total }) => {
            setGenerationStage(step === 'complete' ? 'Saving generated files' : `${name} · ${step.toUpperCase()} ready`);
            setGenerationProgress(23 + Math.round((++steps / (total * 4)) * 72));
          }
        );
        setSavedProject({ id: item.id, projectPath, status: nextStatus });
        setGenerationProgress(100);
        setGenerationStage('Generation complete');
        setGenerationDone(true);
      } catch (error) {
        setGenerationError(error instanceof Error ? error.message : String(error));
      }
    })();
  }, [item.id, projectPath]);
  const reportGenerationError = useCallback((error: Error) => setGenerationError(error.message), []);

  const closeEditor = () => {
    if (saving) return;
    setEditorOpen(false);
    setEditorReady(false);
    setSaveError(null);
  };

  const saveAndCloseEditor = async () => {
    if (saving || !appRef.current) return;
    setSaving(true);
    setSaveError(null);
    try {
      await appRef.current.save();
      setEditorOpen(false);
      setEditorReady(false);
    } catch (error) {
      console.error(error);
      setSaveError(error instanceof Error ? error.message : 'Could not save bitmap font settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box display="flex" flexDirection="column" gap={2} mt={2}>
      <Box
        aria-label={t('details.bitmapFontPreview')}
        bgcolor="action.hover"
        display="flex"
        flexDirection="column"
        gap={1}
        minHeight={132}
        p={2}
        role="region"
      >
        <Typography component="h3" variant="body2">
          {t('details.bitmapFontPreview')}
        </Typography>
        <Typography color="text.secondary" variant="body2">
          {t('details.bitmapFontPreviewUnavailable')}
        </Typography>
        {isOutdated && <Alert severity="warning">{t('details.bitmapFontOutdated')}</Alert>}
        <Box display="flex" gap={1} mt="auto">
          <Button onClick={() => setEditorOpen(true)} size="small" variant="outlined">
            {t('common.edit')}
          </Button>
          <Button
            disabled={!hasSavedProject || generationOpen}
            onClick={startGeneration}
            size="small"
            variant="outlined"
          >
            {t('common.generate')}
          </Button>
        </Box>
      </Box>
      <FolderBundleDetails item={item} />
      <Dialog
        onClose={() => {
          if (generationDone || generationError) setGenerationOpen(false);
        }}
        open={generationOpen}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>{t('bitmapFont.generateTitle')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            {generationStage}
          </Typography>
          <LinearProgress variant={generationProgress > 0 || generationDone ? 'determinate' : 'indeterminate'} value={generationProgress} />
          {!generationDone && !generationError && (
            <Typography color="text.secondary" variant="caption" sx={{ display: 'block', mt: 1 }}>
              Elapsed: {Math.floor(generationSeconds / 60)}:{String(generationSeconds % 60).padStart(2, '0')}
              {generationProgress > 0 ? ` · ${generationProgress}%` : ''}
            </Typography>
          )}
          {generationError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {generationError}
            </Alert>
          )}
          {generationOpen && (
            <Box sx={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
              <BitmapFontApp
                embeddedProject={editorProject}
                onError={reportGenerationError}
                onLoadingStage={setGenerationStage}
                onReady={runGeneration}
                ref={appRef}
                strictFonts
                waitingForProject={!editorProject}
              />
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={!generationDone && !generationError} onClick={() => setGenerationOpen(false)}>
            {t('common.close')}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog fullScreen onClose={closeEditor} open={editorOpen}>
        <DialogTitle sx={{ alignItems: 'center', display: 'flex', justifyContent: 'space-between' }}>
          {t('bitmapFont.editorTitle')}
          <IconButton aria-label={t('common.close')} disabled={saving} onClick={closeEditor}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent
          sx={{
            display: 'flex',
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
            p: '0 8px !important',
            position: 'relative'
          }}
        >
          {editorOpen && (
            <BitmapFontApp
              embeddedProject={editorProject}
              isLoading={!editorReady}
              loadingLabel={t('bitmapFont.editorLoading')}
              onError={reportEditorError}
              onReady={markEditorReady}
              onSave={saveEditor}
              ref={appRef}
              waitingForProject={!editorProject}
            />
          )}
        </DialogContent>
        <DialogActions sx={{ borderTop: 1, borderColor: 'divider', px: 3, py: 1.5 }}>
          {saveError && (
            <Alert severity="error" sx={{ flex: 1, mr: 2 }}>
              {saveError}
            </Alert>
          )}
          <Button disabled={saving} onClick={closeEditor}>
            {t('common.cancel')}
          </Button>
          <Button disabled={saving || !editorReady} onClick={() => appRef.current?.applyAll()}>
            Apply All
          </Button>
          <Button
            disabled={saving || !editorReady}
            onClick={() => {
              void saveAndCloseEditor();
            }}
            variant="contained"
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default BitmapFontDetails;

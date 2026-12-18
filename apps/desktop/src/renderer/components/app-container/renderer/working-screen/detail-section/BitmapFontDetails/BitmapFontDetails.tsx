import type { BitmapFontImageAsset } from '@manticore/project';
import { AssetType, type ProjectContent } from '@manticore/project/types';
import { type FC, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import CloseIcon from '@mui/icons-material/Close';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';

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
  const appRef = useRef<BitmapFontAppHandle>(null);

  useEffect(() => {
    if (!editorOpen) return;
    let cancelled = false;
    setEditorReady(false);
    const loadEditor = async () => {
      const loadFontSource = window.manticore?.loadFontSource;
      const fontIds = (childrenIdsByParentId[item.id] ?? []).filter((id) => contentById[id]?.type === AssetType.Font);
      const [results, data] = await Promise.all([
        loadFontSource
          ? Promise.allSettled(fontIds.map(async (id) => ({ id, name: contentById[id].name, buffer: await loadFontSource(projectPath, id) })))
          : Promise.resolve([]),
        window.manticore?.loadBitmapFontData?.(projectPath, item.id).catch(() => null) ?? Promise.resolve(null)
      ]);
      const fonts = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      if (!cancelled) setEditorProject({ name: item.name, fonts, data });
    };
    void loadEditor();
    return () => { cancelled = true; setEditorProject(null); };
  }, [childrenIdsByParentId, contentById, editorOpen, item.id, item.name, projectPath]);

  const saveEditor = useCallback(async (data: Uint8Array, images?: BitmapFontImageAsset[]) => {
    if (!window.manticore?.saveBitmapFontData) throw new Error('Bitmap font saving is unavailable.');
    if (images) await window.manticore.saveBitmapFontData(projectPath, item.id, data, images);
    else await window.manticore.saveBitmapFontData(projectPath, item.id, data);
  }, [item.id, projectPath]);

  const markEditorReady = useCallback(() => setEditorReady(true), []);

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
        <Typography component="h3" variant="body2">{t('details.bitmapFontPreview')}</Typography>
        <Typography color="text.secondary" variant="body2">
          {t('details.bitmapFontPreviewUnavailable')}
        </Typography>
        <Box mt="auto">
          <Button onClick={() => setEditorOpen(true)} size="small" variant="outlined">
            {t('common.edit')}
          </Button>
        </Box>
      </Box>
      <FolderBundleDetails item={item} />
      <Dialog fullScreen onClose={closeEditor} open={editorOpen}>
        <DialogTitle sx={{ alignItems: 'center', display: 'flex', justifyContent: 'space-between' }}>
          {t('bitmapFont.editorTitle')}
          <IconButton aria-label={t('common.close')} disabled={saving} onClick={closeEditor}><CloseIcon /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden', p: '0 8px !important', position: 'relative' }}>
          {editorOpen && (
            <BitmapFontApp embeddedProject={editorProject ?? undefined} isLoading={!editorReady} loadingLabel={t('bitmapFont.editorLoading')} onReady={markEditorReady} onSave={saveEditor} ref={appRef} waitingForProject={!editorProject} />
          )}
        </DialogContent>
        <DialogActions sx={{ borderTop: 1, borderColor: 'divider', px: 3, py: 1.5 }}>
          {saveError && <Alert severity="error" sx={{ flex: 1, mr: 2 }}>{saveError}</Alert>}
          <Button disabled={saving} onClick={closeEditor}>{t('common.cancel')}</Button>
          <Button disabled={saving || !editorReady} onClick={() => { void saveAndCloseEditor(); }} variant="contained">{t('common.save')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default BitmapFontDetails;

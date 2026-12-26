import type { BitmapFontGenerationStatus } from '@manticore/project';
import type { ProjectContent } from '@manticore/project/types';
import { type FC, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Box, Button, Typography } from '@mui/material';

import { useProjectStructure } from '../../../../project-structure-context';

import { FolderBundleDetails } from '../folder-bundle-details';

import { EditBitmapFontDialog } from './edit-bitmap-font-dialog';
import { GenerateBitmapFontDialog } from './generate-bitmap-font-dialog';

type SavedProject = { id: number; projectPath: string; status: BitmapFontGenerationStatus };
type DialogState = { mode: 'edit' } | { mode: 'generate'; version: number };

const BitmapFontDetails: FC<{ item: ProjectContent }> = ({ item }) => {
  const { t } = useTranslation();
  const { projectPath } = useProjectStructure();
  const [savedProject, setSavedProject] = useState<SavedProject | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const status = savedProject?.id === item.id && savedProject.projectPath === projectPath ? savedProject.status : null;
  const hasSavedProject = status?.hasProject === true;
  const isOutdated =
    status?.generatedVersion !== null &&
    status?.generatedVersion !== undefined &&
    status.generatedVersion !== status.projectVersion;
  const saveGeneration = useRef(0);

  const updateStatus = useCallback(
    (status: BitmapFontGenerationStatus) => {
      saveGeneration.current += 1;
      setSavedProject({ id: item.id, projectPath, status });
    },
    [item.id, projectPath]
  );

  useEffect(() => {
    let cancelled = false;
    const generation = saveGeneration.current;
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

  const openEditor = () => setDialog({ mode: 'edit' });
  const startGeneration = () => {
    if (status?.hasProject) setDialog({ mode: 'generate', version: status.projectVersion });
  };
  const closeDialog = useCallback(() => setDialog(null), []);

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
          <Button onClick={openEditor} size="small" variant="outlined">
            {t('common.edit')}
          </Button>
          <Button
            disabled={!hasSavedProject || dialog?.mode === 'generate'}
            onClick={startGeneration}
            size="small"
            variant="outlined"
          >
            {t('common.generate')}
          </Button>
        </Box>
      </Box>
      <FolderBundleDetails item={item} />
      {dialog?.mode === 'edit' && (
        <EditBitmapFontDialog item={item} onClose={closeDialog} onStatusChange={updateStatus} />
      )}
      {dialog?.mode === 'generate' && (
        <GenerateBitmapFontDialog
          item={item}
          version={dialog.version}
          onClose={closeDialog}
          onStatusChange={updateStatus}
        />
      )}
    </Box>
  );
};

export default BitmapFontDetails;

import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Button, DialogActions, DialogContent, Typography } from '@mui/material';

import type { BitmapFontDialogProps } from '../../bitmap-font-project';

import { ACTION_IDS, STYLES } from './constants';
import { LeftBar } from './left-bar';
import { RightBar } from './right-bar';
import { useEditContent } from './use-edit-content';
import WorkSpace from './work-space';

type Props = BitmapFontDialogProps & { onLoadingChange: (loading: boolean) => void };

const EditContent: FC<Props> = ({ item, onClose, onLoadingChange, onStatusChange }) => {
  const { t } = useTranslation();
  const {
    progress,
    reportPreview,
    isReady,
    isLoading,
    phase,
    error,
    effectConfigs,
    imageDrafts,
    dispatch,
    workspace,
    fontConfig,
    globalMetric,
    glyphs,
    handleActionClick
  } = useEditContent(item, onClose, onStatusChange, onLoadingChange);

  return (
    <>
      <DialogContent
        role={isLoading ? 'status' : undefined}
        aria-label={isLoading ? t('bitmapFont.editorLoading') : undefined}
        aria-busy={isLoading || (phase === 'ready' && !isReady)}
        sx={STYLES.content}
      >
        <fieldset disabled={!isReady} inert={!isReady} style={{ display: 'contents' }}>
          <LeftBar fontConfig={fontConfig} globalMetric={globalMetric} glyphs={glyphs} phase={phase} />
          <WorkSpace
            reportPreview={reportPreview}
            dispatch={dispatch}
            workspace={workspace}
            groups={glyphs.groups}
            phase={phase}
          />
          <RightBar imageDrafts={imageDrafts} effectConfigs={effectConfigs} dispatch={dispatch} phase={phase} />
        </fieldset>
      </DialogContent>
      <DialogActions sx={STYLES.actions}>
        {progress && (
          <Typography aria-live="polite" aria-atomic="true" variant="body2" noWrap sx={{ mr: 'auto' }}>
            {progress.percent}% · {t(`bitmapFont.${progress.stage}`, { ...progress.source })}
          </Typography>
        )}
        {error && (
          <Alert severity="error" sx={STYLES.error}>
            {error}
          </Alert>
        )}
        {ACTION_IDS.map((id) => (
          <Button
            key={id}
            disabled={!isReady}
            id={id}
            loading={phase === 'loading'}
            onClick={handleActionClick}
            variant={id === 'save' ? 'contained' : 'text'}
          >
            {t(`common.${id}`)}
          </Button>
        ))}
      </DialogActions>
    </>
  );
};

export default EditContent;

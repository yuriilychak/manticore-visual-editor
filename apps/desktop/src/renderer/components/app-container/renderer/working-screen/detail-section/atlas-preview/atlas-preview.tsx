import { type FC, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Box, Button, Typography } from '@mui/material';

import AtlasGenerationProgressDialog from './atlas-generation-progress-dialog';
import ConfigureSpritesheetsDialog from './configure-spritesheets-dialog';
import { useAtlasPreview } from './use-atlas-preview';

type AtlasPreviewProps = { atlasIds: readonly number[] };

const AtlasPreview: FC<AtlasPreviewProps> = ({ atlasIds }) => {
  const { t } = useTranslation();
  const [spritesheetsOpen, setSpritesheetsOpen] = useState(false);
  const { applying, cancel, error, generate, generationProgress, generatableAtlases, preview } = useAtlasPreview(atlasIds);
  const atlasId = atlasIds.length === 1 ? atlasIds[0] : undefined;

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
      <AtlasGenerationProgressDialog onCancel={cancel} open={applying} progress={generationProgress} total={generatableAtlases.length} />
      {spritesheetsOpen && atlasId !== undefined && (
        <ConfigureSpritesheetsDialog atlasId={atlasId} onClose={() => setSpritesheetsOpen(false)} open={spritesheetsOpen} />
      )}
      <Box alignItems="center" display="flex">
        <Typography component="h3" variant="body2">
          {t('details.atlasPreview')}
        </Typography>
      </Box>
      {error && <Alert severity="warning">{error}</Alert>}
      {preview ? (
        <>
          <Box
            alt={t('details.atlasPreview')}
            component="img"
            maxHeight={384}
            maxWidth="100%"
            src={preview.url}
            sx={{ imageRendering: 'pixelated', objectFit: 'contain' }}
          />
          <Typography variant="body2">
            {t('details.atlasSize', { height: preview.quad.height, width: preview.quad.width })}
          </Typography>
          {preview.quad.outdated && <Alert severity="warning">{t('details.atlasOutdated')}</Alert>}
        </>
      ) : (
        <Typography color="text.secondary" variant="body2">
          {t('details.atlasPreviewUnavailable')}
        </Typography>
      )}
      <Box display="flex" gap={1} mt="auto">
        {atlasId !== undefined && (
          <Button
            color="secondary"
            disabled={!generatableAtlases.length}
            onClick={() => setSpritesheetsOpen(true)}
            size="small"
            variant="outlined"
          >
            {t('details.spritesheets')}
          </Button>
        )}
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
    </Box>
  );
};

export default AtlasPreview;

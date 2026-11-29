import { type FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, Box, Button, Typography } from '@mui/material';

import AtlasGenerationProgressDialog from './AtlasGenerationProgressDialog';
import { useAtlasPreview } from './useAtlasPreview';

type AtlasPreviewProps = { atlasIds: readonly number[] };

const AtlasPreview: FC<AtlasPreviewProps> = ({ atlasIds }) => {
  const { t } = useTranslation();
  const { applying, error, generate, generationProgress, generatableAtlases, preview } = useAtlasPreview(atlasIds);

  return <Box aria-label={t('details.atlasPreview')} bgcolor="action.hover" display="flex" flexDirection="column" gap={1} minHeight={132} p={2} role="region">
    <AtlasGenerationProgressDialog open={applying} progress={generationProgress} total={generatableAtlases.length} />
    <Box alignItems="center" display="flex" justifyContent="space-between">
      <Typography component="h3" variant="body2">{t('details.atlasPreview')}</Typography>
      <Button disabled={applying || !generatableAtlases.length} loading={applying} onClick={generate} size="small" variant="contained">{t('common.generate')}</Button>
    </Box>
    {error && <Alert severity="warning">{error}</Alert>}
    {preview ? <>
      <Box alt={t('details.atlasPreview')} component="img" maxHeight={384} maxWidth="100%" src={preview.url} sx={{ imageRendering: 'pixelated', objectFit: 'contain' }} />
      <Typography variant="body2">{t('details.atlasSize', { height: preview.quad.height, width: preview.quad.width })}</Typography>
      {preview.quad.outdated && <Alert severity="warning">{t('details.atlasOutdated')}</Alert>}
    </> : <Typography color="text.secondary" variant="body2">{t('details.atlasPreviewUnavailable')}</Typography>}
  </Box>;
};

export default AtlasPreview;

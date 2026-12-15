import type { ProjectContent } from '@manticore/project/types';
import { type FC } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Button, Typography } from '@mui/material';

import { FolderBundleDetails } from '../FolderBundleDetails';

const BitmapFontDetails: FC<{ item: ProjectContent }> = ({ item }) => {
  const { t } = useTranslation();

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
          <Button onClick={() => undefined} size="small" variant="outlined">
            {t('common.edit')}
          </Button>
        </Box>
      </Box>
      <FolderBundleDetails item={item} />
    </Box>
  );
};

export default BitmapFontDetails;

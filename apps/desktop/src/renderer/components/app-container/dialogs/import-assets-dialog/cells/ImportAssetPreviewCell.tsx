import { useTranslation } from 'react-i18next';

import FontDownloadRounded from '@mui/icons-material/FontDownloadRounded';
import ImageRounded from '@mui/icons-material/ImageRounded';
import { Box, CircularProgress, TableCell, Tooltip } from '@mui/material';

import { getFileName, isFont, isImage, toFileUrl } from '../helpers';

type ImportAssetPreviewCellProps = {
  filePath: string;
  isProcessing: boolean;
  previewUrl?: string;
};

export const ImportAssetPreviewCell = ({ filePath, isProcessing, previewUrl }: ImportAssetPreviewCellProps) => {
  const { t } = useTranslation();
  const image = isImage(filePath);
  const font = isFont(filePath);
  const source = previewUrl ?? (image ? toFileUrl(filePath) : undefined);
  const Icon = font ? FontDownloadRounded : ImageRounded;

  return (
    <TableCell>
      <Tooltip
        disableHoverListener={!source}
        slotProps={{ tooltip: { sx: { bgcolor: 'background.paper', maxWidth: 'none', p: 1 } } }}
        title={source
          ? <Box alt={getFileName(filePath)} component="img" src={source} sx={{ display: 'block', maxHeight: 256, maxWidth: 256 }} />
          : ''}
      >
        {isProcessing
          ? <CircularProgress aria-label={`${t('importAssets.preview')} ${getFileName(filePath)}`} size={18} />
          : <Icon color={source ? 'primary' : 'disabled'} fontSize="small" />}
      </Tooltip>
    </TableCell>
  );
};

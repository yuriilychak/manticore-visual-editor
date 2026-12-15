import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { TableCell, TableRow } from '@mui/material';

import { TABLE_GRID_COLUMNS } from '../constants';

const EmptyImportAssetsRow = () => {
  const { t } = useTranslation();

  return (
    <TableRow sx={{ display: 'grid', gridTemplateColumns: TABLE_GRID_COLUMNS }}>
      <TableCell colSpan={5} sx={{ gridColumn: '1 / -1' }}>
        {t('importAssets.noAssets')}
      </TableCell>
    </TableRow>
  );
};

export default memo(EmptyImportAssetsRow);

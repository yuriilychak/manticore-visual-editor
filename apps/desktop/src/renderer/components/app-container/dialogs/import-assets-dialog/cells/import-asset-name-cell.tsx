import { TableCell } from '@mui/material';

import { getAssetName } from '../helpers';

type ImportAssetNameCellProps = {
  filePath: string;
};

export const ImportAssetNameCell = ({ filePath }: ImportAssetNameCellProps) => (
  <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
    {getAssetName(filePath)}
  </TableCell>
);

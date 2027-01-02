import { isAssetName } from '@manticore/project/validation';
import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import { InputAdornment, TableCell, TextField, Tooltip } from '@mui/material';

import { getFileName } from '../helpers';

type ImportAssetNameCellProps = {
  disabled: boolean;
  filePath: string;
  name: string;
  onRename: (filePath: string, name: string) => void;
};

const ImportAssetNameCell = ({ disabled, filePath, name, onRename }: ImportAssetNameCellProps) => {
  const { t } = useTranslation();
  const invalid = !isAssetName(name);
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => onRename(filePath, event.target.value);
  const warning = t('importAssets.invalidName');

  return (
    <TableCell sx={{ minWidth: 0 }}>
      <TextField
        disabled={disabled}
        error={invalid}
        fullWidth
        onChange={handleChange}
        size="small"
        slotProps={{
          htmlInput: { 'aria-label': `${t('importAssets.rename')} ${getFileName(filePath)}` },
          input: {
            startAdornment: invalid && (
              <InputAdornment position="start">
                <Tooltip title={warning}>
                  <WarningAmberRounded aria-label={warning} color="warning" fontSize="small" tabIndex={0} />
                </Tooltip>
              </InputAdornment>
            )
          }
        }}
        value={name}
        variant="standard"
      />
    </TableCell>
  );
};

export default ImportAssetNameCell;

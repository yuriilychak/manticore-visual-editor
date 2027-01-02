import { memo } from 'react';

import { TableRow } from '@mui/material';

import { TABLE_GRID_COLUMNS, TABLE_ROW_HEIGHT } from '../constants';

import { ImportAssetActionsCell } from './import-asset-actions-cell';
import { ImportAssetExtensionCell } from './import-asset-extension-cell';
import ImportAssetNameCell from './import-asset-name-cell';
import { ImportAssetPreviewCell } from './import-asset-preview-cell';
import { ImportAssetTypeCell } from './import-asset-type-cell';

type ImportAssetRowProps = {
  disabled: boolean;
  filePath: string;
  isProcessing: boolean;
  name: string;
  onRename: (filePath: string, name: string) => void;
  onRemove: (filePath: string) => void;
  previewUrl?: string;
  start: number;
};

const ImportAssetRow = ({
  disabled,
  filePath,
  isProcessing,
  name,
  onRename,
  onRemove,
  previewUrl,
  start
}: ImportAssetRowProps) => (
  <TableRow
    sx={{
      display: 'grid',
      gridTemplateColumns: TABLE_GRID_COLUMNS,
      height: TABLE_ROW_HEIGHT,
      left: 0,
      position: 'absolute',
      transform: `translateY(${start}px)`,
      width: '100%'
    }}
  >
    <ImportAssetPreviewCell filePath={filePath} isProcessing={isProcessing} previewUrl={previewUrl} />
    <ImportAssetNameCell disabled={disabled} filePath={filePath} name={name} onRename={onRename} />
    <ImportAssetExtensionCell filePath={filePath} />
    <ImportAssetTypeCell filePath={filePath} />
    <ImportAssetActionsCell disabled={disabled} filePath={filePath} onRemove={onRemove} />
  </TableRow>
);

export default memo(ImportAssetRow);

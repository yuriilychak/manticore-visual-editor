import { type FC } from 'react';
import { useTranslation } from 'react-i18next';

import { type SvgIconComponent } from '@mui/icons-material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DeleteIcon from '@mui/icons-material/Delete';
import { IconButton, Tooltip } from '@mui/material';

import { type PolygonActionId } from './types';

const polygonActionIcons: Record<PolygonActionId, SvgIconComponent> = {
  previous: ArrowBackIcon,
  next: ArrowForwardIcon,
  delete: DeleteIcon
};

type PolygonActionButtonProps = {
  disabled: boolean;
  id: PolygonActionId;
  onAction: (id: PolygonActionId) => void;
};

const PolygonActionButton: FC<PolygonActionButtonProps> = ({ disabled, id, onAction }) => {
  const { t } = useTranslation();
  const Icon = polygonActionIcons[id];
  const label = t(`details.${id}Polygon`);

  return <Tooltip title={label}>
    <IconButton aria-label={label} disabled={disabled} onClick={() => onAction(id)}><Icon /></IconButton>
  </Tooltip>;
};

export default PolygonActionButton;

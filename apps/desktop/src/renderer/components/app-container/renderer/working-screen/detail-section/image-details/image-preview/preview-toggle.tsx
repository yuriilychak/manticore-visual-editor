import { type Dispatch, type FC, memo, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Switch, type SwitchProps, Typography } from '@mui/material';

import type { PreviewToggleId } from './constants';

type PreviewToggleProps = {
  checked: boolean;
  disabled: boolean;
  id: PreviewToggleId;
  setCheckedByToggleId: Dispatch<SetStateAction<Record<PreviewToggleId, boolean>>>;
};

const PreviewToggle: FC<PreviewToggleProps> = ({ checked, disabled, id, setCheckedByToggleId }) => {
  const { t } = useTranslation();
  const label = id === 'slice9' ? 'details.slice9' : id === 'polygon' ? 'details.showPolygon' : 'details.showTriangles';
  const onChange: NonNullable<SwitchProps['onChange']> = (_event, value) => setCheckedByToggleId((current) => ({ ...current, [id]: value }));

  return (
    <Box alignItems="center" display="flex" flexDirection="column">
      <Typography lineHeight={1} variant="caption">{t(`details.${id}`)}</Typography>
      <Switch slotProps={{ input: { 'aria-label': t(label) } }} checked={checked} disabled={disabled} onChange={onChange} size="small" sx={{ mt: -0.5 }} />
    </Box>
  );
};

export default memo(PreviewToggle);

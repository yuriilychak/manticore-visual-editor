import type { FieldProps } from '@bitmap-font/types';
import type { ChangeEvent, FC } from 'react';
import { useTranslation } from 'react-i18next';

import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';

const CompositField: FC<FieldProps<boolean, 'composit'>> = ({ id, value, onChange }) => {
  const { t } = useTranslation();

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(event.target.checked, id);
  };

  return (
    <Box sx={{ px: 2, display: 'flex', alignItems: 'center' }}>
      <FormControlLabel
        control={<Checkbox checked={value} name={id} onChange={handleChange} />}
        label={t(`bitmapFont.${id}`)}
      />
      <Tooltip title={t(`bitmapFont.${id}Description`)}>
        <IconButton size="small" aria-label={t(`bitmapFont.${id}Help`)}>
          <InfoOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
};

export default CompositField;

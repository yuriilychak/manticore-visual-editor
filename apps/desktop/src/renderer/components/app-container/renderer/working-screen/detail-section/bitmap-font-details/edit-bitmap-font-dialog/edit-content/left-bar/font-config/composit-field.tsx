import { STYLES } from '@bitmap-font/constants';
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
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            sx={{ p: '4px', '& .MuiSvgIcon-root': STYLES.sectionIcon }}
            checked={value}
            name={id}
            onChange={handleChange}
          />
        }
        sx={{ m: 0 }}
        slotProps={{ typography: { sx: { fontSize: '0.75rem' } } }}
        label={t(`bitmapFont.${id}`)}
      />
      <Tooltip title={t(`bitmapFont.${id}Description`)}>
        <IconButton
          size="small"
          sx={{ p: 0, '&::after': { content: '""', position: 'absolute', inset: '-4px' } }}
          aria-label={t(`bitmapFont.${id}Help`)}
        >
          <InfoOutlinedIcon sx={STYLES.sectionIcon} />
        </IconButton>
      </Tooltip>
    </Box>
  );
};

export default CompositField;

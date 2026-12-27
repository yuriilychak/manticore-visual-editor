import type { FieldProps } from '@bitmap-font/types';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Slider from '@mui/material/Slider';
import Typography from '@mui/material/Typography';

const PercentageField = <Id extends string>({ id, value, onChange }: FieldProps<number, Id>) => {
  const { t } = useTranslation();
  const label = t(`bitmapFont.${id}`);

  const handleChange = (_event: Event, next: number | number[]) => {
    if (typeof next === 'number') onChange(next, id);
  };

  return (
    <Box sx={{ mb: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
        <Typography variant="body2">{label}</Typography>
        <Typography variant="body2">{value}%</Typography>
      </Box>
      <Slider name={id} aria-label={label} size="small" value={value} min={0} max={100} onChange={handleChange} />
    </Box>
  );
};

export default PercentageField;

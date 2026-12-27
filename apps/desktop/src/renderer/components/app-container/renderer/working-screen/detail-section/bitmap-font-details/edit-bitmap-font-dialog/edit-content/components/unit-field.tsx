import type { FieldProps } from '@bitmap-font/types';
import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';

interface UnitFieldProps<Id extends string> extends FieldProps<number, Id> {
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

const UnitField = <Id extends string>({
  id,
  value,
  disabled = false,
  onChange,
  min,
  max,
  step,
  unit = 'px'
}: UnitFieldProps<Id>) => {
  const { t } = useTranslation();
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(Number(event.target.value), id);
  };

  return (
    <TextField
      disabled={disabled}
      fullWidth
      label={t(`bitmapFont.${id}`)}
      name={id}
      margin="none"
      onChange={handleChange}
      size="small"
      slotProps={{
        htmlInput: { min, max, step },
        input: unit ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } : undefined
      }}
      type="number"
      value={value}
      variant="outlined"
      sx={{
        flex: '1 1 0',
        minWidth: 0,
        '& .MuiOutlinedInput-root': { height: 24, pr: 1 },
        '& .MuiInputLabel-root': { fontSize: '0.75rem' },
        '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
          transform: 'translate(9px, 4px) scale(1)'
        },
        '& .MuiInputAdornment-root': { ml: 0, '& .MuiTypography-root': { fontSize: '0.7rem' } },
        '& input[type=number]': {
          px: 1,
          py: 0,
          height: 24,
          fontSize: '0.75rem',
          textAlign: 'right',
          MozAppearance: 'textfield'
        },
        '& input::-webkit-inner-spin-button, & input::-webkit-outer-spin-button': {
          WebkitAppearance: 'none',
          m: 0
        }
      }}
    />
  );
};

export default UnitField;

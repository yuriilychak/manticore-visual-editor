import type { FieldProps } from '@bitmap-font/types';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Typography from '@mui/material/Typography';

type RadioGroupFieldProps<Value extends string | number, Id extends string> = FieldProps<Value, Id> & {
  options: Readonly<Record<string, Value>>;
  name?: string;
  labelKey?: string;
  ariaLabelKey?: string;
  noWrap?: boolean;
};

const RadioGroupField = <Value extends string | number, Id extends string>({
  id,
  value,
  options,
  onChange,
  name,
  labelKey = id,
  ariaLabelKey = labelKey,
  noWrap
}: RadioGroupFieldProps<Value, Id>) => {
  const { t } = useTranslation();
  return (
    <Box>
      <Typography variant="body2">{t(`bitmapFont.${labelKey}`)}</Typography>
      <RadioGroup
        row
        aria-label={t(`bitmapFont.${ariaLabelKey}`)}
        name={name}
        value={value}
        onChange={(_, raw) => {
          const selected = Object.values(options).find((option) => String(option) === raw);
          if (selected !== undefined) onChange(selected, id);
        }}
        sx={noWrap ? { flexWrap: 'nowrap' } : undefined}
      >
        {Object.entries(options).map(([key, option]) => (
          <FormControlLabel
            key={key}
            value={option}
            control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
            label={t(`bitmapFont.${key}`)}
            sx={{ mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }}
          />
        ))}
      </RadioGroup>
    </Box>
  );
};

export default RadioGroupField;

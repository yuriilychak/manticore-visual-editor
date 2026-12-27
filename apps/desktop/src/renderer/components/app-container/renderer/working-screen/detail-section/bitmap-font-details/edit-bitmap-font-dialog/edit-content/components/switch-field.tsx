import type { FieldProps } from '@bitmap-font/types';
import { useTranslation } from 'react-i18next';

import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';

type SwitchFieldProps<Id extends string> = FieldProps<boolean, Id> & {
  disabled?: boolean;
};

const SwitchField = <Id extends string>({ id, value, onChange, disabled }: SwitchFieldProps<Id>) => {
  const { t } = useTranslation();

  return (
    <FormControlLabel
      control={
        <Switch name={id} size="small" checked={value} onChange={(event) => onChange(event.target.checked, id)} />
      }
      disabled={disabled}
      label={t(`bitmapFont.${id}`)}
      sx={{ mx: 0, mb: 2, '& .MuiFormControlLabel-label': { typography: 'body2' } }}
    />
  );
};

export default SwitchField;

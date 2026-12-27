import type { FieldProps } from '@bitmap-font/types';
import { useTranslation } from 'react-i18next';

import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';

type SwitchFieldProps<Id extends string> = FieldProps<boolean, Id> & {
  disabled?: boolean;
  labelPlacement?: 'top' | 'end';
  labelKey?: string;
  titleKey?: string;
};

const SwitchField = <Id extends string>({
  id,
  value,
  onChange,
  disabled,
  labelPlacement = 'end',
  labelKey = id,
  titleKey
}: SwitchFieldProps<Id>) => {
  const { t } = useTranslation();

  return (
    <FormControlLabel
      control={
        <Switch name={id} size="small" checked={value} onChange={(event) => onChange(event.target.checked, id)} />
      }
      disabled={disabled}
      labelPlacement={labelPlacement}
      label={t(`bitmapFont.${labelKey}`)}
      title={titleKey ? t(`bitmapFont.${titleKey}`) : undefined}
      sx={
        labelPlacement === 'top'
          ? { m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }
          : { mx: 0, mb: 2, '& .MuiFormControlLabel-label': { typography: 'body2' } }
      }
    />
  );
};

export default SwitchField;

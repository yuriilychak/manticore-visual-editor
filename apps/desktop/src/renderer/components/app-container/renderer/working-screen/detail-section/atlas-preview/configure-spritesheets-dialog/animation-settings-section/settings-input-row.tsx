import type { ChangeEventHandler } from 'react';
import { useTranslation } from 'react-i18next';

import { TextField } from '@mui/material';

import {
  OFFSET_INPUT_ROW_CONFIG,
  POSITIVE_INPUT_ROW_CONFIG
} from './constants';

type SettingsInputRowProps = {
  disabled: boolean;
  isPositive?: boolean;
  onChange: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  values: Readonly<Record<string, number>>;
};

const SettingsInputRow = ({ disabled, isPositive, onChange, values }: SettingsInputRowProps) => {
  const { t } = useTranslation();
  const { ids, inputProps } = isPositive ? POSITIVE_INPUT_ROW_CONFIG : OFFSET_INPUT_ROW_CONFIG;

  return ids.map((id) => (
    <TextField
      {...inputProps}
      slotProps={id === 'fps' ? { htmlInput: { min: 1, max: 256, step: 1 } } : inputProps.slotProps}
      disabled={disabled}
      id={id}
      key={id}
      label={t(`details.${id}`)}
      onChange={onChange}
      value={values[id]}
    />
  ));
};

export default SettingsInputRow;

import { STYLES } from '@bitmap-font/constants';
import type { FieldProps } from '@bitmap-font/types';
import type { FC, Ref } from 'react';
import { useTranslation } from 'react-i18next';

import TextField from '@mui/material/TextField';

type CharactersFieldProps = FieldProps<string, 'characters'> & {
  inputRef: Ref<HTMLTextAreaElement>;
  pendingApply?: boolean;
};

const CharactersField: FC<CharactersFieldProps> = ({ id, value, onChange, inputRef, pendingApply }) => {
  const { t } = useTranslation();

  return (
    <TextField
      name={id}
      label={t(`bitmapFont.${id}`)}
      inputRef={inputRef}
      helperText={pendingApply ? t(`bitmapFont.${id}Help`) : undefined}
      value={value}
      fullWidth
      multiline
      rows={4}
      size="small"
      onChange={(event) => onChange(event.target.value, id)}
      onCompositionEnd={(event) => {
        if (event.target instanceof HTMLTextAreaElement) onChange(event.target.value, id);
      }}
      sx={{ '& .MuiInputLabel-root': { fontSize: '0.75rem' } }}
      slotProps={{ input: { sx: STYLES.glyphTextInput }, htmlInput: { spellCheck: false } }}
    />
  );
};

export default CharactersField;

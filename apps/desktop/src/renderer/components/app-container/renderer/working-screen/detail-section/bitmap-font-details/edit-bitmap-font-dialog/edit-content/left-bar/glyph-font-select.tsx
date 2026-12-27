import type { FieldProps, GlyphFont } from '@bitmap-font/types';
import { type FC, useId } from 'react';
import { useTranslation } from 'react-i18next';

import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Select, { type SelectChangeEvent } from '@mui/material/Select';

type Props = FieldProps<number | null, 'fontSourceIndex'> & { fonts: readonly GlyphFont[] };

const GlyphFontSelect: FC<Props> = ({ fonts, id, value, onChange }) => {
  const { t } = useTranslation();
  const labelId = useId();

  const handleChange = (event: SelectChangeEvent<string>) => {
    onChange(Number(event.target.value), id);
  };

  return (
    <FormControl
      fullWidth
      size="small"
      sx={{
        '& .MuiOutlinedInput-root': { height: 24 },
        '& .MuiInputLabel-root': { fontSize: '0.75rem' },
        '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
          transform: 'translate(9px, 4px) scale(1)'
        },
        '& .MuiSelect-select': { px: 1, py: 0, fontSize: '0.75rem' }
      }}
    >
      <InputLabel id={labelId}>{t('bitmapFont.charsetFont')}</InputLabel>
      <Select
        labelId={labelId}
        label={t('bitmapFont.charsetFont')}
        value={String(fonts.some((font) => font.sourceIndex === value) ? value : (fonts[0]?.sourceIndex ?? ''))}
        disabled={fonts.length === 0}
        onChange={handleChange}
      >
        {fonts.map((font) => (
          <MenuItem key={font.family} value={String(font.sourceIndex)}>
            {font.sourceName ?? font.family}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
};

export default GlyphFontSelect;

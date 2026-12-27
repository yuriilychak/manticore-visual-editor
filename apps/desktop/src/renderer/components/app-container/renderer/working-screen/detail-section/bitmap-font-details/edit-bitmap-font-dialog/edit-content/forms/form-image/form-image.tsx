import UnitField from '@bitmap-font/components/unit-field';
import {
  type PatternTextureData,
  Repetition,
  setPatternImage,
  setPatternRepetition,
  setPatternScale
} from '@bitmap-font/store';
import { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';

import FileSelector from './file-selector';

interface FormImageProps {
  patternTexture: PatternTextureData;
  // Optional action overrides (for stroke mode)
  onImageChange?: (buffer: ArrayBuffer) => void;
  onRepetitionChange?: (repetition: Repetition) => void;
  onScaleChange?: (scale: number) => void;
}

const FormImage: FunctionComponent<FormImageProps> = ({
  patternTexture,
  onImageChange,
  onRepetitionChange,
  onScaleChange
}) => {
  const { t } = useTranslation();
  const { scale, src, repetition } = patternTexture;

  // Use provided callbacks or default to fill actions
  const handleImageChange = onImageChange || setPatternImage;
  const handleRepetitionChange = onRepetitionChange || setPatternRepetition;
  const handleScaleChange = onScaleChange || setPatternScale;

  return (
    <Box sx={{ px: 2, my: 4, display: 'flex', alignItems: 'stretch', gap: 1 }}>
      <Box sx={{ display: 'flex', flex: '1 1 0', minWidth: 0, flexDirection: 'column', gap: 1 }}>
        <UnitField id="scale" value={scale} min={0.01} step={0.1} unit="" onChange={handleScaleChange} />
        <TextField
          select
          fullWidth
          label={t('bitmapFont.repeat')}
          size="small"
          variant="outlined"
          value={repetition}
          onChange={(e) => handleRepetitionChange(e.target.value as Repetition)}
          sx={{
            '& .MuiOutlinedInput-root': { height: 24 },
            '& .MuiInputLabel-root': { fontSize: '0.75rem' },
            '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
              transform: 'translate(9px, 4px) scale(1)'
            },
            '& .MuiSelect-select': { px: 1, py: 0, fontSize: '0.75rem' }
          }}
        >
          <MenuItem value="repeat">{t('bitmapFont.repeat')}</MenuItem>
          <MenuItem value="repeat-x">{t('bitmapFont.repeatX')}</MenuItem>
          <MenuItem value="repeat-y">{t('bitmapFont.repeatY')}</MenuItem>
          <MenuItem value="no-repeat">{t('bitmapFont.noRepeat')}</MenuItem>
        </TextField>
      </Box>
      <FileSelector src={src} onChange={handleImageChange} />
    </Box>
  );
};

export default FormImage;

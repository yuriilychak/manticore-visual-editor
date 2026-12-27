import GradientPicker from '@bitmap-font/components/gradient-picker';
import GradientPresetPicker from '@bitmap-font/components/gradient-preset-picker';
import WrappedSketchPicker from '@bitmap-font/components/wrapped-sketch-picker';
import {
  addGradientColor,
  type GradientData,
  type GradientPaletteItem,
  GradientType,
  setGradientAngle,
  setGradientType,
  updateGradientPalette
} from '@bitmap-font/store';
import type { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Typography from '@mui/material/Typography';

import FormAngle from './form-angle';

const radioLabelSx = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } };

interface FormGradientProps {
  gradient: GradientData;
  radioGroupName: string;
  // Optional action overrides (for stroke mode)
  onTypeChange?: (type: number) => void;
  onAngleChange?: (angle: number) => void;
  onColorAdd?: (offset: number, color: string) => void;
  onPaletteUpdate?: (palette: GradientPaletteItem[]) => void;
}

const FormGradient: FunctionComponent<FormGradientProps> = ({
  gradient,
  radioGroupName,
  onTypeChange,
  onAngleChange,
  onColorAdd,
  onPaletteUpdate
}) => {
  const { t } = useTranslation();
  const { type, angle, palette } = gradient;

  // Use provided callbacks or default to fill actions
  const handleTypeChange = onTypeChange || setGradientType;
  const handleAngleChange = onAngleChange || setGradientAngle;
  const handleColorAdd = onColorAdd || addGradientColor;
  const handlePaletteUpdate = onPaletteUpdate || updateGradientPalette;

  return (
    <>
      <Box sx={{ px: 2, my: 4, display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <FormAngle angle={angle} onChange={handleAngleChange} />
        <Box sx={{ flex: '0 0 auto' }}>
          <Typography variant="body2">{t('bitmapFont.type')}</Typography>
          <RadioGroup
            row
            aria-label={t('bitmapFont.gradientType')}
            name={radioGroupName}
            value={type}
            onChange={(event) => handleTypeChange(Number(event.target.value))}
            sx={{ flexWrap: 'nowrap' }}
          >
            <FormControlLabel
              value={GradientType.LINEAR}
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.linear')}
              sx={radioLabelSx}
            />
            <FormControlLabel
              value={GradientType.RADIAL}
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.radial')}
              sx={radioLabelSx}
            />
          </RadioGroup>
        </Box>
      </Box>
      <Box paddingX={2} marginY={4}>
        <GradientPicker
          palette={palette}
          onAdd={(e) => handleColorAdd(e.offset, e.color)}
          onUpdate={handlePaletteUpdate}
        >
          <WrappedSketchPicker />
        </GradientPicker>
      </Box>
      <Box paddingX={2} marginY={4}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          {t('bitmapFont.presets')}
        </Typography>
        <GradientPresetPicker onApply={handlePaletteUpdate} />
      </Box>
    </>
  );
};

export default FormGradient;

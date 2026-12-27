import GradientPicker from '@bitmap-font/components/gradient-picker';
import GradientPresetPicker from '@bitmap-font/components/gradient-preset-picker';
import RadioGroupField from '@bitmap-font/components/radio-group-field';
import WrappedSketchPicker from '@bitmap-font/components/wrapped-sketch-picker';
import { type GradientData, type GradientPaletteItem, GradientType } from '@snowb/font-engine';
import type { FunctionComponent } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import FormAngle from './form-angle';

const GRADIENT_TYPES = { linear: GradientType.LINEAR, radial: GradientType.RADIAL };

interface FormGradientProps {
  gradient: GradientData;
  radioGroupName: string;
  onTypeChange: (type: number) => void;
  onAngleChange: (angle: number) => void;
  onColorAdd: (offset: number, color: string) => void;
  onPaletteUpdate: (palette: GradientPaletteItem[]) => void;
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

  return (
    <>
      <Box sx={{ px: 2, my: 4, display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <FormAngle angle={angle} onChange={onAngleChange} />
        <Box sx={{ flex: '0 0 auto' }}>
          <RadioGroupField
            id="type"
            ariaLabelKey="gradientType"
            name={radioGroupName}
            value={type}
            options={GRADIENT_TYPES}
            onChange={onTypeChange}
            noWrap
          />
        </Box>
      </Box>
      <Box paddingX={2} marginY={4}>
        <GradientPicker palette={palette} onAdd={(e) => onColorAdd(e.offset, e.color)} onUpdate={onPaletteUpdate}>
          <WrappedSketchPicker />
        </GradientPicker>
      </Box>
      <Box paddingX={2} marginY={4}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          {t('bitmapFont.presets')}
        </Typography>
        <GradientPresetPicker onApply={onPaletteUpdate} />
      </Box>
    </>
  );
};

export default FormGradient;

import RadioGroupField from '@bitmap-font/components/radio-group-field';
import {
  FillType,
  type GradientData,
  type GradientPaletteItem,
  type PatternTextureData,
  type Repetition
} from '@bitmap-font/store';
import { FunctionComponent } from 'react';

import Box from '@mui/material/Box';

import FormColor from './form-color';
import FormGradient from './form-gradient';
import FormImage from './form-image';

const FILL_TYPES = { solid: FillType.SOLID, gradient: FillType.GRADIENT, image: FillType.IMAGE };

interface FormFillProps {
  type: FillType;
  color: string;
  gradient: GradientData;
  patternTexture: PatternTextureData;
  radioLabelKey: 'type' | 'fillType';
  radioGroupName: string;
  onTypeChange: (type: FillType) => void;
  onColorChange: (color: string) => void;
  // Gradient action overrides (for stroke mode)
  onGradientTypeChange?: (type: number) => void;
  onGradientAngleChange?: (angle: number) => void;
  onGradientColorAdd?: (offset: number, color: string) => void;
  onGradientPaletteUpdate?: (palette: GradientPaletteItem[]) => void;
  // Pattern texture action overrides (for stroke mode)
  onPatternImageChange?: (buffer: ArrayBuffer) => void;
  onPatternRepetitionChange?: (repetition: Repetition) => void;
  onPatternScaleChange?: (scale: number) => void;
}

const FormFill: FunctionComponent<FormFillProps> = ({
  type,
  color,
  gradient,
  patternTexture,
  radioLabelKey,
  radioGroupName,
  onTypeChange,
  onColorChange,
  onGradientTypeChange,
  onGradientAngleChange,
  onGradientColorAdd,
  onGradientPaletteUpdate,
  onPatternImageChange,
  onPatternRepetitionChange,
  onPatternScaleChange
}) => {
  return (
    <>
      <Box paddingX={2} marginY={4}>
        <RadioGroupField
          id={radioLabelKey}
          name={radioGroupName}
          value={type}
          options={FILL_TYPES}
          onChange={onTypeChange}
        />
      </Box>
      {type === FillType.SOLID ? (
        <Box paddingX={2} marginY={4}>
          <FormColor color={color} onChange={onColorChange} />
        </Box>
      ) : null}
      {type === FillType.GRADIENT ? (
        <FormGradient
          gradient={gradient}
          radioGroupName={`${radioGroupName}-gradient`}
          onTypeChange={onGradientTypeChange}
          onAngleChange={onGradientAngleChange}
          onColorAdd={onGradientColorAdd}
          onPaletteUpdate={onGradientPaletteUpdate}
        />
      ) : null}
      {type === FillType.IMAGE ? (
        <FormImage
          patternTexture={patternTexture}
          onImageChange={onPatternImageChange}
          onRepetitionChange={onPatternRepetitionChange}
          onScaleChange={onPatternScaleChange}
        />
      ) : null}
    </>
  );
};

export default FormFill;

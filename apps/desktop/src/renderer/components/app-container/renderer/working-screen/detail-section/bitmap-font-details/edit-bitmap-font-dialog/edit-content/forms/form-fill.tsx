import ColorInput from '@bitmap-font/components/color-input';
import RadioGroupField from '@bitmap-font/components/radio-group-field';
import {
  type FillData,
  FillType,
  type GradientData,
  type GradientPaletteItem,
  type PatternTextureData,
  type Repetition
} from '@snowb/font-engine';
import { FunctionComponent } from 'react';

import Box from '@mui/material/Box';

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
  onChange: <K extends 'color' | 'type'>(value: FillData[K], id: K) => void;
  onGradientTypeChange: (type: number) => void;
  onGradientAngleChange: (angle: number) => void;
  onGradientColorAdd: (offset: number, color: string) => void;
  onGradientPaletteUpdate: (palette: GradientPaletteItem[]) => void;
  onPatternImageChange: (buffer: ArrayBuffer) => void;
  onPatternRepetitionChange: (repetition: Repetition) => void;
  onPatternScaleChange: (scale: number) => void;
}

const FormFill: FunctionComponent<FormFillProps> = ({
  type,
  color,
  gradient,
  patternTexture,
  radioLabelKey,
  radioGroupName,
  onChange,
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
          id="type"
          labelKey={radioLabelKey}
          name={radioGroupName}
          value={type}
          options={FILL_TYPES}
          onChange={onChange}
        />
      </Box>
      {type === FillType.SOLID ? (
        <Box paddingX={2} marginY={4}>
          <ColorInput showLabel id="color" value={color} onChange={onChange} />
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

import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import Typography from '@mui/material/Typography'
import { FunctionComponent } from 'react'
import {
  FillType,
  type GradientData,
  type GradientPaletteItem,
  type PatternTextureData,
  type Repetition,
} from 'src/store/legend'

import FormColor from '../form-color'
import FormGradient from '../form-gradient'
import FormImage from '../form-image'

const radioLabelSx = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }

interface FormFillProps {
  type: FillType
  color: string
  gradient: GradientData
  patternTexture: PatternTextureData
  radioLabel: string
  radioGroupName: string
  onTypeChange: (type: FillType) => void
  onColorChange: (color: string) => void
  // Gradient action overrides (for stroke mode)
  onGradientTypeChange?: (type: number) => void
  onGradientAngleChange?: (angle: number) => void
  onGradientColorAdd?: (offset: number, color: string) => void
  onGradientPaletteUpdate?: (palette: GradientPaletteItem[]) => void
  // Pattern texture action overrides (for stroke mode)
  onPatternImageChange?: (buffer: ArrayBuffer) => void
  onPatternRepetitionChange?: (repetition: Repetition) => void
  onPatternScaleChange?: (scale: number) => void
}

const FormFill: FunctionComponent<FormFillProps> = ({
  type,
  color,
  gradient,
  patternTexture,
  radioLabel,
  radioGroupName,
  onTypeChange,
  onColorChange,
  onGradientTypeChange,
  onGradientAngleChange,
  onGradientColorAdd,
  onGradientPaletteUpdate,
  onPatternImageChange,
  onPatternRepetitionChange,
  onPatternScaleChange,
}) => {
  return (
    <>
      <Box paddingX={2} marginY={4}>
        <Typography variant='body2'>{radioLabel}</Typography>
        <RadioGroup
          row
          aria-label={radioLabel}
          name={radioGroupName}
          value={type}
          onChange={(e) => onTypeChange(Number(e.target.value))}
        >
          <FormControlLabel
            value={FillType.SOLID}
            control={
              <Radio
                size='small'
                color='default'
                sx={{ p: 0.5 }}
              />
            }
            label='Solid'
            sx={radioLabelSx}
          />
          <FormControlLabel
            value={FillType.GRADIENT}
            control={
              <Radio
                size='small'
                color='default'
                sx={{ p: 0.5 }}
              />
            }
            label='Gradient'
            sx={radioLabelSx}
          />
          <FormControlLabel
            value={FillType.IMAGE}
            control={
              <Radio
                size='small'
                color='default'
                sx={{ p: 0.5 }}
              />
            }
            label='Image'
            sx={radioLabelSx}
          />
        </RadioGroup>
      </Box>
      {type === FillType.SOLID ? (
        <Box paddingX={2} marginY={4}>
          <FormColor
            color={color}
            onChange={onColorChange}
          />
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
  )
}

export default FormFill

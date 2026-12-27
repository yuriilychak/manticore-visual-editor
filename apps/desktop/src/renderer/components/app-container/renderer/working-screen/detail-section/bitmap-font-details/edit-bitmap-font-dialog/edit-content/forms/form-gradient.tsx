import GradientPicker from '@bitmap-font/components/gradient-picker'
import GradientPresetPicker from '@bitmap-font/components/gradient-preset-picker'
import WrappedSketchPicker from '@bitmap-font/components/wrapped-sketch-picker'
import {
  addGradientColor,
  deleteGradientPreset,
  type GradientData,
  type GradientPaletteItem,
  GradientType,
  saveGradientPreset,
  setGradientAngle,
  setGradientType,
  updateGradientPalette,
  useGradientPresets,
} from '@bitmap-font/store'
import type { GradientColor } from '@snowb/font-engine'
import { type FunctionComponent, useCallback } from 'react'

import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import Typography from '@mui/material/Typography'

import FormAngle from './form-angle'

const radioLabelSx = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }

interface FormGradientProps {
  gradient: GradientData
  radioGroupName: string
  // Optional action overrides (for stroke mode)
  onTypeChange?: (type: number) => void
  onAngleChange?: (angle: number) => void
  onColorAdd?: (offset: number, color: string) => void
  onPaletteUpdate?: (palette: GradientPaletteItem[]) => void
}

const FormGradient: FunctionComponent<FormGradientProps> = ({
  gradient,
  radioGroupName,
  onTypeChange,
  onAngleChange,
  onColorAdd,
  onPaletteUpdate,
}) => {
  const { type, angle, palette } = gradient
  const presets = useGradientPresets()

  // Use provided callbacks or default to fill actions
  const handleTypeChange = onTypeChange || setGradientType
  const handleAngleChange = onAngleChange || setGradientAngle
  const handleColorAdd = onColorAdd || addGradientColor
  const handlePaletteUpdate = onPaletteUpdate || updateGradientPalette

  const handleApplyPreset = useCallback(
    (presetPalette: GradientColor[]) => {
      const baseId = Date.now()
      const converted: GradientPaletteItem[] = presetPalette.map(
        (item, index) => ({
          ...item,
          id: baseId + index,
        }),
      )
      handlePaletteUpdate(converted)
    },
    [handlePaletteUpdate],
  )

  const handleSavePreset = useCallback(
    (name: string) => {
      saveGradientPreset(name, palette)
    },
    [palette],
  )

  return (
    <>
      <Box sx={{ px: 2, my: 4, display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <FormAngle angle={angle} onChange={handleAngleChange} />
        <Box sx={{ flex: '0 0 auto' }}>
          <Typography variant='body2'>Type</Typography>
          <RadioGroup
            row
            aria-label='Gradient type'
            name={radioGroupName}
            value={type}
            onChange={(event) => handleTypeChange(Number(event.target.value))}
            sx={{ flexWrap: 'nowrap' }}
          >
            <FormControlLabel
              value={GradientType.LINEAR}
              control={<Radio size='small' color='default' sx={{ p: 0.5 }} />}
              label='Linear'
              sx={radioLabelSx}
            />
            <FormControlLabel
              value={GradientType.RADIAL}
              control={<Radio size='small' color='default' sx={{ p: 0.5 }} />}
              label='Radial'
              sx={radioLabelSx}
            />
          </RadioGroup>
        </Box>
      </Box>
      <Box paddingX={2} marginY={4}>
        <GradientPicker
          palette={palette}
          onAdd={(e) => handleColorAdd(e.offset, e.color)}
          onUpdate={(newPalette: GradientPaletteItem[]) =>
            handlePaletteUpdate(newPalette)
          }
        >
          <WrappedSketchPicker />
        </GradientPicker>
      </Box>
      <Box paddingX={2} marginY={4}>
        <Typography variant='subtitle2' sx={{ mb: 1 }}>
          Presets
        </Typography>
        <GradientPresetPicker
          presets={presets}
          onApply={handleApplyPreset}
          onSave={handleSavePreset}
          onDelete={deleteGradientPreset}
        />
      </Box>
    </>
  )
}

export default FormGradient

import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import Typography from '@mui/material/Typography'
import Switch from '@mui/material/Switch'
import { FunctionComponent } from 'react'
import FormFill from 'src/app/layout/common/FormFill'
import UnitField from 'src/app/components/UnitField'
import {
  addStrokeGradientColor,
  setStrokeColor,
  setStrokeFillType,
  setStrokeGradientAngle,
  setStrokeGradientType,
  setStrokeLineCap,
  setStrokeLineJoin,
  setStrokePatternImage,
  setStrokePatternRepetition,
  setStrokePatternScale,
  setStrokeType,
  setStrokeWidth,
  setStrokeScaleWithFont,
  setUseStroke,
  updateStrokeGradientPalette,
  useStroke,
  useStrokeEnabled,
} from 'src/store/legend'

import RightBarSection from './RightBarSection'

// 0: outer, 1: middle, 2: inner — matches strokePosition values in styleStore
const STROKE_OUTER = 0
const STROKE_MIDDLE = 1
const STROKE_INNER = 2

const radioLabelSx = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }

const StrokeConfig: FunctionComponent = () => {
  const stroke = useStroke()
  const useStrokeValue = useStrokeEnabled()

  const {
    width,
    lineJoin,
    lineCap,
    strokeType,
    type,
    color,
    gradient,
    patternTexture,
  } = stroke

  return (
    <RightBarSection
      enabled={useStrokeValue}
      title={
        <FormControlLabel
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          control={
            <Switch
              size='small'
              checked={useStrokeValue}
              onChange={(e) => setUseStroke(e.target.checked)}
            />
          }
          label='Stroke'
          labelPlacement='start'
          sx={{ m: 0, gap: 1 }}
        />
      }
    >
      <Box
        sx={
          useStrokeValue
            ? {}
            : {
                opacity: 0.3,
                pointerEvents: 'none',
              }
        }
      >
        <Box sx={{ px: 2, my: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <UnitField
            label='Width'
            value={width ?? 0}
            disabled={!useStrokeValue}
            min={0}
            onChange={setStrokeWidth}
          />
          <FormControlLabel
            control={<Switch size='small' checked={stroke.scaleWithFont} onChange={(event) => setStrokeScaleWithFont(event.target.checked)} />}
            label='Scale'
            title='Scale stroke width with font size'
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant='body2'>Type</Typography>
          <RadioGroup
            row
            aria-label='Stroke type'
            value={strokeType}
            onChange={(event) => setStrokeType(Number(event.target.value) as 0 | 1 | 2)}
          >
            <FormControlLabel value={STROKE_OUTER} control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Outer' sx={radioLabelSx} />
            <FormControlLabel value={STROKE_MIDDLE} control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Middle' sx={radioLabelSx} />
            <FormControlLabel value={STROKE_INNER} control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Inner' sx={radioLabelSx} />
          </RadioGroup>
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant='body2'>Line Cap</Typography>
          <RadioGroup
            row
            aria-label='Stroke line cap'
            value={lineCap}
            onChange={(event) => setStrokeLineCap(event.target.value as CanvasLineCap)}
          >
            <FormControlLabel value='butt' control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Butt' sx={radioLabelSx} />
            <FormControlLabel value='round' control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Round' sx={radioLabelSx} />
            <FormControlLabel value='square' control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Square' sx={radioLabelSx} />
          </RadioGroup>
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant='body2'>Line Join</Typography>
          <RadioGroup
            row
            aria-label='Stroke line join'
            value={lineJoin}
            onChange={(event) => setStrokeLineJoin(event.target.value as CanvasLineJoin)}
          >
            <FormControlLabel value='miter' control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Miter' sx={radioLabelSx} />
            <FormControlLabel value='round' control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Round' sx={radioLabelSx} />
            <FormControlLabel value='bevel' control={<Radio size='small' color='default' sx={{ p: 0.5 }} />} label='Bevel' sx={radioLabelSx} />
          </RadioGroup>
        </Box>
        <FormFill
          type={type}
          radioLabel='Fill Type'
          radioGroupName='stroke-fill-type'
          color={color}
          gradient={gradient}
          patternTexture={patternTexture}
          onTypeChange={setStrokeFillType}
          onColorChange={setStrokeColor}
          onGradientTypeChange={setStrokeGradientType}
          onGradientAngleChange={setStrokeGradientAngle}
          onGradientColorAdd={addStrokeGradientColor}
          onGradientPaletteUpdate={updateStrokeGradientPalette}
          onPatternImageChange={setStrokePatternImage}
          onPatternRepetitionChange={setStrokePatternRepetition}
          onPatternScaleChange={setStrokePatternScale}
        />
      </Box>
    </RightBarSection>
  )
}

export default StrokeConfig

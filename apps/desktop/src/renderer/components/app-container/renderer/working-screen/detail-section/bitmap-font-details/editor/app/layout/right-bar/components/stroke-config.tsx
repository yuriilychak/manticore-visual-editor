import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import Typography from '@mui/material/Typography'
import Switch from '@mui/material/Switch'
import { FunctionComponent } from 'react'
import FormFill from 'src/app/layout/common/form-fill'
import UnitField from 'src/app/components/unit-field'
import { applyEffectDraft, setEffectDraft, setEffectEnabled, strokeFillDraftActions, useEffectDirty, useEffectDraft } from 'src/store/legend/stores/effect-draft-store'

import RightBarSection from './right-bar-section'

const radioLabelSx = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }

const StrokeConfig: FunctionComponent = () => {
  const stroke = useEffectDraft('stroke')
  const useStrokeValue = useEffectDraft('useStroke')
  const dirty = useEffectDirty('stroke')

  const {
    width,
    lineJoin,
    lineCap,
    type,
    color,
    gradient,
    patternTexture,
  } = stroke

  return (
    <RightBarSection
      enabled={useStrokeValue}
      onApply={() => applyEffectDraft('stroke')}
      applyDisabled={!dirty}
      applyLabel='Outline'
      title={
        <FormControlLabel
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          control={
            <Switch
              size='small'
              checked={useStrokeValue}
              onChange={(e) => setEffectEnabled('stroke', e.target.checked)}
            />
          }
          label='Outline'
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
            onChange={(value) => setEffectDraft('stroke', { width: value })}
          />
          <FormControlLabel
            control={<Switch size='small' checked={stroke.scaleWithFont} onChange={(event) => setEffectDraft('stroke', { scaleWithFont: event.target.checked })} />}
            label='Scale'
            title='Scale outline width with font size'
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant='body2'>Line Cap</Typography>
          <RadioGroup
            row
            aria-label='Stroke line cap'
            value={lineCap}
            onChange={(event) => setEffectDraft('stroke', { lineCap: event.target.value as CanvasLineCap })}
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
            onChange={(event) => setEffectDraft('stroke', { lineJoin: event.target.value as CanvasLineJoin })}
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
          onTypeChange={strokeFillDraftActions.setType}
          onColorChange={strokeFillDraftActions.setColor}
          onGradientTypeChange={strokeFillDraftActions.setGradientType}
          onGradientAngleChange={strokeFillDraftActions.setGradientAngle}
          onGradientColorAdd={strokeFillDraftActions.addGradientColor}
          onGradientPaletteUpdate={strokeFillDraftActions.updateGradientPalette}
          onPatternImageChange={strokeFillDraftActions.setPatternImage}
          onPatternRepetitionChange={strokeFillDraftActions.setPatternRepetition}
          onPatternScaleChange={strokeFillDraftActions.setPatternScale}
        />
      </Box>
    </RightBarSection>
  )
}

export default StrokeConfig

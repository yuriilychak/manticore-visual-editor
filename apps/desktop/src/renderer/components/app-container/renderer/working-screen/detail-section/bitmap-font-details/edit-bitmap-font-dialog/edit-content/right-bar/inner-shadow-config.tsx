import ColorInput from '@bitmap-font/components/color-input'
import UnitField from '@bitmap-font/components/unit-field'
import { applyEffectDraft, setEffectDraft, setEffectEnabled, useEffectDirty, useEffectDraft } from '@bitmap-font/store/effect-draft-store'
import { FunctionComponent } from 'react'

import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Switch from '@mui/material/Switch'
import Tooltip from '@mui/material/Tooltip'

import RightBarSection from './right-bar-section'

const InnerShadowConfig: FunctionComponent = () => {
  const innerShadowEnabled = useEffectDraft('useInnerShadow')
  const innerShadow = useEffectDraft('innerShadow')
  const dirty = useEffectDirty('innerShadow')

  return (
    <RightBarSection
      enabled={innerShadowEnabled}
      onApply={() => applyEffectDraft('innerShadow')}
      applyDisabled={!dirty}
      applyLabel='Inner Shadow'
      title={
        <FormControlLabel
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          control={
            <Switch
              size='small'
              checked={innerShadowEnabled}
              onChange={(e) => setEffectEnabled('innerShadow', e.target.checked)}
            />
          }
          label='Inner Shadow'
          labelPlacement='start'
          sx={{ m: 0, gap: 1 }}
        />
      }
    >
      <Box
        sx={
          innerShadowEnabled
            ? {}
            : {
                opacity: 0.3,
                pointerEvents: 'none',
              }
        }
      >
        <Box sx={{ px: 2, my: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <UnitField
            id='offsetX'
            value={innerShadow?.offsetX ?? 0}
            disabled={!innerShadowEnabled}
            onChange={(value) => setEffectDraft('innerShadow', { offsetX: value })}
          />
          <UnitField
            id='offsetY'
            value={innerShadow?.offsetY ?? 0}
            disabled={!innerShadowEnabled}
            onChange={(value) => setEffectDraft('innerShadow', { offsetY: value })}
          />
          <UnitField
            id='blur'
            value={innerShadow?.blur ?? 0}
            disabled={!innerShadowEnabled}
            min={0}
            onChange={(value) => setEffectDraft('innerShadow', { blur: value })}
          />
          <Tooltip title='Color'>
            <Box sx={{ flex: '0 0 auto', display: 'flex' }}>
              <ColorInput color={innerShadow?.color || ''} onChange={(value) => setEffectDraft('innerShadow', { color: value })} />
            </Box>
          </Tooltip>
          <FormControlLabel
            control={<Switch size='small' checked={innerShadow.scaleWithFont} onChange={(event) => setEffectDraft('innerShadow', { scaleWithFont: event.target.checked })} />}
            label='Scale'
            title='Scale inner shadow blur and offsets with font size'
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>
      </Box>
    </RightBarSection>
  )
}

export default InnerShadowConfig

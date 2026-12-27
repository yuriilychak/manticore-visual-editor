import ColorInput from '@bitmap-font/components/color-input'
import UnitField from '@bitmap-font/components/unit-field'
import { applyEffectDraft, setEffectDraft, setEffectEnabled, useEffectDirty, useEffectDraft } from '@bitmap-font/store/effect-draft-store'
import { FunctionComponent } from 'react'

import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Switch from '@mui/material/Switch'
import Tooltip from '@mui/material/Tooltip'

import RightBarSection from './right-bar-section'

const ShadowConfig: FunctionComponent = () => {
  const shadowEnabled = useEffectDraft('useShadow')
  const shadow = useEffectDraft('shadow')
  const dirty = useEffectDirty('shadow')

  return (
    <RightBarSection
      enabled={shadowEnabled}
      onApply={() => applyEffectDraft('shadow')}
      applyDisabled={!dirty}
      applyLabel='Shadow'
      title={
        <FormControlLabel
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          control={
            <Switch
              size='small'
              checked={shadowEnabled}
              onChange={(e) => setEffectEnabled('shadow', e.target.checked)}
            />
          }
          label='Shadow'
          labelPlacement='start'
          sx={{ m: 0, gap: 1 }}
        />
      }
    >
      <Box
        sx={
          shadowEnabled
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
            value={shadow?.offsetX ?? 0}
            disabled={!shadowEnabled}
            onChange={(value) => setEffectDraft('shadow', { offsetX: value })}
          />
          <UnitField
            id='offsetY'
            value={shadow?.offsetY ?? 0}
            disabled={!shadowEnabled}
            onChange={(value) => setEffectDraft('shadow', { offsetY: value })}
          />
          <UnitField
            id='blur'
            value={shadow?.blur ?? 0}
            disabled={!shadowEnabled}
            min={0}
            onChange={(value) => setEffectDraft('shadow', { blur: value })}
          />
          <Tooltip title='Color'>
            <Box sx={{ flex: '0 0 auto', display: 'flex' }}>
              <ColorInput color={shadow?.color || ''} onChange={(value) => setEffectDraft('shadow', { color: value })} />
            </Box>
          </Tooltip>
          <FormControlLabel
            control={<Switch size='small' checked={shadow.scaleWithFont} onChange={(event) => setEffectDraft('shadow', { scaleWithFont: event.target.checked })} />}
            label='Scale'
            title='Scale shadow blur and offsets with font size'
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>
      </Box>
    </RightBarSection>
  )
}

export default ShadowConfig

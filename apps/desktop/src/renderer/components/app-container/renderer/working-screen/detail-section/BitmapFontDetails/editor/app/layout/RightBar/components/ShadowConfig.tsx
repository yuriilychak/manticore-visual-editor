import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Switch from '@mui/material/Switch'
import Tooltip from '@mui/material/Tooltip'
import { FunctionComponent } from 'react'
import ColorInput from 'src/app/components/ColorInput'
import UnitField from 'src/app/components/UnitField'
import {
  setShadowBlur,
  setShadowScaleWithFont,
  setShadowColor,
  setShadowOffsetX,
  setShadowOffsetY,
  setUseShadow,
  useShadow,
  useShadowEnabled,
} from 'src/store/legend'

import RightBarSection from './RightBarSection'

const ShadowConfig: FunctionComponent = () => {
  const shadowEnabled = useShadowEnabled()
  const shadow = useShadow()

  return (
    <RightBarSection
      enabled={shadowEnabled}
      title={
        <FormControlLabel
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          control={
            <Switch
              size='small'
              checked={shadowEnabled}
              onChange={(e) => setUseShadow(e.target.checked)}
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
            label='X'
            value={shadow?.offsetX ?? 0}
            disabled={!shadowEnabled}
            onChange={setShadowOffsetX}
          />
          <UnitField
            label='Y'
            value={shadow?.offsetY ?? 0}
            disabled={!shadowEnabled}
            onChange={setShadowOffsetY}
          />
          <UnitField
            label='Blur'
            value={shadow?.blur ?? 0}
            disabled={!shadowEnabled}
            min={0}
            onChange={setShadowBlur}
          />
          <Tooltip title='Color'>
            <Box sx={{ flex: '0 0 auto', display: 'flex' }}>
              <ColorInput color={shadow?.color || ''} onChange={setShadowColor} />
            </Box>
          </Tooltip>
          <FormControlLabel
            control={<Switch size='small' checked={shadow.scaleWithFont} onChange={(event) => setShadowScaleWithFont(event.target.checked)} />}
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

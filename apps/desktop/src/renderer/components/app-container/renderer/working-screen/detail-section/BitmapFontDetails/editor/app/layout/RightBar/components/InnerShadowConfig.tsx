import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import Switch from '@mui/material/Switch'
import Tooltip from '@mui/material/Tooltip'
import { FunctionComponent } from 'react'
import ColorInput from 'src/app/components/ColorInput'
import UnitField from 'src/app/components/UnitField'
import {
  setInnerShadowBlur,
  setInnerShadowScaleWithFont,
  setInnerShadowColor,
  setInnerShadowOffsetX,
  setInnerShadowOffsetY,
  setUseInnerShadow,
  useInnerShadow,
  useInnerShadowEnabled,
} from 'src/store/legend'

import RightBarSection from './RightBarSection'

const InnerShadowConfig: FunctionComponent = () => {
  const innerShadowEnabled = useInnerShadowEnabled()
  const innerShadow = useInnerShadow()

  return (
    <RightBarSection
      enabled={innerShadowEnabled}
      title={
        <FormControlLabel
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          control={
            <Switch
              size='small'
              checked={innerShadowEnabled}
              onChange={(e) => setUseInnerShadow(e.target.checked)}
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
            label='X'
            value={innerShadow?.offsetX ?? 0}
            disabled={!innerShadowEnabled}
            onChange={setInnerShadowOffsetX}
          />
          <UnitField
            label='Y'
            value={innerShadow?.offsetY ?? 0}
            disabled={!innerShadowEnabled}
            onChange={setInnerShadowOffsetY}
          />
          <UnitField
            label='Blur'
            value={innerShadow?.blur ?? 0}
            disabled={!innerShadowEnabled}
            min={0}
            onChange={setInnerShadowBlur}
          />
          <Tooltip title='Color'>
            <Box sx={{ flex: '0 0 auto', display: 'flex' }}>
              <ColorInput color={innerShadow?.color || ''} onChange={setInnerShadowColor} />
            </Box>
          </Tooltip>
          <FormControlLabel
            control={<Switch size='small' checked={innerShadow.scaleWithFont} onChange={(event) => setInnerShadowScaleWithFont(event.target.checked)} />}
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

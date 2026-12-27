import ConfigSection from '@bitmap-font/components/config-section'
import UnitField from '@bitmap-font/components/unit-field'
import { applyFontDraft, setFontDraft, useFontDraft } from '@bitmap-font/store/font-draft-store'
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits'
import { FunctionComponent } from 'react'

import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import Box from '@mui/material/Box'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'

import VariationAxes from './variation-axes'

const FontConfig: FunctionComponent = () => {
  const { size, lineHeight, sizeRange, composit, dirty } = useFontDraft()

  return (
    <ConfigSection title='Font' onApply={applyFontDraft} applyDisabled={!dirty}>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Font Size' value={size} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={(value) => setFontDraft({ size: value, sizeRange: [value, value] })} />
        <UnitField label='Line Height' value={lineHeight} min={1} onChange={(value) => setFontDraft({ lineHeight: value })} />
      </Box>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Min Size' value={sizeRange[0]} min={MIN_FONT_SIZE} max={size} onChange={(min) => setFontDraft({ sizeRange: [min, sizeRange[1]] })} />
        <UnitField label='Max Size' value={sizeRange[1]} min={size} max={MAX_FONT_SIZE} onChange={(max) => setFontDraft({ sizeRange: [sizeRange[0], max] })} />
      </Box>
      <Box sx={{ px: 2, my: 4 }}>
        <VariationAxes />
      </Box>
      <Box sx={{ px: 2, display: 'flex', alignItems: 'center' }}>
        <FormControlLabel control={<Checkbox checked={composit} onChange={(event) => setFontDraft({ composit: event.target.checked })} />} label='Composit' />
        <Tooltip title='Store glyph effects as separate sprites so a game can tint and combine them at runtime.'>
          <IconButton size='small' aria-label='About composit fonts'><InfoOutlinedIcon fontSize='small' /></IconButton>
        </Tooltip>
      </Box>
    </ConfigSection>
  )
}

export default FontConfig

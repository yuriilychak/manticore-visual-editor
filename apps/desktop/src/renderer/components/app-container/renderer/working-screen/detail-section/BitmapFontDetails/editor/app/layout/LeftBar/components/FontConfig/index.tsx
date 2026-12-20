import Box from '@mui/material/Box'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import Tooltip from '@mui/material/Tooltip'
import { FunctionComponent } from 'react'
import ConfigSection from 'src/app/components/ConfigSection'
import UnitField from 'src/app/components/UnitField'
import { setCompositFont, setGlyphFontSizeRange, setOutputFontSize, setOutputLineHeight, useOutputFont } from 'src/store/legend'
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from 'src/store/legend/fontSizeLimits'

import VariationAxes from './VariationAxes'

const FontConfig: FunctionComponent = () => {
  const { size, lineHeight, sizeRange, composit } = useOutputFont()

  return (
    <ConfigSection title='Font'>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Font Size' value={size} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={setOutputFontSize} />
        <UnitField label='Line Height' value={lineHeight} min={1} onChange={setOutputLineHeight} />
      </Box>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Min Size' value={sizeRange[0]} min={MIN_FONT_SIZE} max={size} onChange={(min) => setGlyphFontSizeRange([min, sizeRange[1]])} />
        <UnitField label='Max Size' value={sizeRange[1]} min={size} max={MAX_FONT_SIZE} onChange={(max) => setGlyphFontSizeRange([sizeRange[0], max])} />
      </Box>
      <Box sx={{ px: 2, my: 4 }}>
        <VariationAxes />
      </Box>
      <Box sx={{ px: 2, display: 'flex', alignItems: 'center' }}>
        <FormControlLabel control={<Checkbox checked={composit} onChange={(event) => setCompositFont(event.target.checked)} />} label='Composit' />
        <Tooltip title='Store glyph effects as separate sprites so a game can tint and combine them at runtime.'>
          <IconButton size='small' aria-label='About composit fonts'><InfoOutlinedIcon fontSize='small' /></IconButton>
        </Tooltip>
      </Box>
    </ConfigSection>
  )
}

export default FontConfig

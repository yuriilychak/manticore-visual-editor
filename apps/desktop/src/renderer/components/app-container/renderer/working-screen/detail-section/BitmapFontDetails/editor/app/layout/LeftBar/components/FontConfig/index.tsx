import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import ConfigSection from 'src/app/components/ConfigSection'
import UnitField from 'src/app/components/UnitField'
import { setGlyphFontSizeRange, setOutputFontSize, setOutputLineHeight, useOutputFont } from 'src/store/legend'

import VariationAxes from './VariationAxes'

const FontConfig: FunctionComponent = () => {
  const { size, lineHeight, sizeRange } = useOutputFont()

  return (
    <ConfigSection title='Font'>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Font Size' value={size} min={1} max={255} onChange={setOutputFontSize} />
        <UnitField label='Line Height' value={lineHeight} min={1} onChange={setOutputLineHeight} />
      </Box>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Min Size' value={sizeRange[0]} min={1} max={size} onChange={(min) => setGlyphFontSizeRange([min, sizeRange[1]])} />
        <UnitField label='Max Size' value={sizeRange[1]} min={size} max={255} onChange={(max) => setGlyphFontSizeRange([sizeRange[0], max])} />
      </Box>
      <Box sx={{ px: 2, my: 4 }}>
        <VariationAxes />
      </Box>
    </ConfigSection>
  )
}

export default FontConfig

import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { FunctionComponent } from 'react'
import ConfigSection from 'src/app/components/ConfigSection'
import UnitField from 'src/app/components/UnitField'
import { setXFractional, useXFractional } from 'src/store/legend'

const Experimental: FunctionComponent = () => {
  const xFractional = useXFractional()

  return (
    <ConfigSection title='Experimental'>
      <Box sx={{ px: 2, my: 4 }}>
        <UnitField
          label='xFractional'
          value={xFractional}
          min={0}
          max={7}
          step={1}
          unit='bits'
          onChange={setXFractional}
        />
      </Box>
      <Box sx={{ px: 2, mb: 4 }}>
        <Typography variant='body2' color='text.secondary'>
          Fixed-point format for fractional advance and kerning fields in BMFont
          export.
        </Typography>
      </Box>
    </ConfigSection>
  )
}

export default Experimental

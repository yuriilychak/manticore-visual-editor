import UnitField from '@bitmap-font/components/unit-field'
import { FunctionComponent } from 'react'

import Box from '@mui/material/Box'

interface SetHandle {
  (value: number): void
}

interface FormAdjustMetricProps {
  xAdvance: number
  xOffset: number
  yOffset: number
  setXAdvance: SetHandle
  setXOffset: SetHandle
  setYOffset: SetHandle
}

const FormAdjustMetric: FunctionComponent<FormAdjustMetricProps> = (
  props: FormAdjustMetricProps,
) => {
  const { xAdvance, xOffset, yOffset, setXAdvance, setXOffset, setYOffset } =
    props

  return (
    <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
      <UnitField label='xAdvance' value={xAdvance} onChange={setXAdvance} />
      <UnitField label='xOffset' value={xOffset} onChange={setXOffset} />
      <UnitField label='yOffset' value={yOffset} onChange={setYOffset} />
    </Box>
  )
}

export default FormAdjustMetric

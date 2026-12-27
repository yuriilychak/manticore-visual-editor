import ColorInput from '@bitmap-font/components/color-input'
import { FunctionComponent } from 'react'

import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'

interface FormColorProps {
  color: string
  onChange(color: string): void
}

const FormColor: FunctionComponent<FormColorProps> = (
  props: FormColorProps,
) => {
  const { color, onChange } = props

  return (
    <Box>
      <Typography variant='body2'>Color</Typography>
      <ColorInput color={color} onChange={onChange} />
    </Box>
  )
}

export default FormColor

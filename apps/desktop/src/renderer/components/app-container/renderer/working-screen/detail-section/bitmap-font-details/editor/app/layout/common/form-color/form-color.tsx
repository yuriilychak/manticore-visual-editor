import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { FunctionComponent } from 'react'
import ColorInput from 'src/app/components/color-input'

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

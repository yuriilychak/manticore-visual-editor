import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import AnglePicker, { type AnglePickerProps } from 'src/app/components/angle-picker'
import UnitField from 'src/app/components/unit-field'

const FormAngle: FunctionComponent<AnglePickerProps> = ({ angle, onChange }) => (
  <Box sx={{ display: 'flex', flex: '1 1 0', minWidth: 0, alignItems: 'center', gap: 1 }}>
    <UnitField label='Angle' value={angle} unit='°' onChange={onChange} />
    <AnglePicker width={24} angle={angle} onChange={onChange} />
  </Box>
)

export default FormAngle

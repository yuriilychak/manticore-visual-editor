import { FunctionComponent } from 'react'
import UnitField from 'src/app/components/UnitField'
import { setLineHeight, useFontLineHeight, useFontSize } from 'src/store/legend'

const LineHeight: FunctionComponent = () => {
  const size = useFontSize()
  const lineHeight = useFontLineHeight()

  const handleChange = (value: number): void => {
    if (size > 0) setLineHeight(value / size)
  }

  return (
    <UnitField
      label='Line Height'
      value={Math.round(lineHeight * size)}
      min={1}
      onChange={handleChange}
    />
  )
}

export default LineHeight

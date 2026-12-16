import { FunctionComponent } from 'react'
import UnitField from 'src/app/components/UnitField'
import { setFontSize, useFontSize } from 'src/store/legend'

const FontSize: FunctionComponent = () => {
  const size = useFontSize()

  return <UnitField label='Font Size' value={size} min={1} onChange={setFontSize} />
}

export default FontSize

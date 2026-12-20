import { FunctionComponent } from 'react'
import UnitField from 'src/app/components/UnitField'
import { setFontSize, useFontSize } from 'src/store/legend'
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from 'src/store/legend/fontSizeLimits'

const FontSize: FunctionComponent = () => {
  const size = useFontSize()

  return <UnitField label='Font Size' value={size} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={setFontSize} />
}

export default FontSize

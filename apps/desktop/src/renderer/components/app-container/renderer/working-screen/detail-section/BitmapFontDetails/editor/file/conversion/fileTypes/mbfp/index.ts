import { ConversionFileItem } from '../type'

import decode from './decode'
import { check } from './utils'

const bitmapFontProjectFile: ConversionFileItem = {
  ext: '.mbfp',
  check,
  decode,
}

export { default as encode } from './encode'
export { getVersion, isBitmapFontProjectFile } from './utils'
export default bitmapFontProjectFile

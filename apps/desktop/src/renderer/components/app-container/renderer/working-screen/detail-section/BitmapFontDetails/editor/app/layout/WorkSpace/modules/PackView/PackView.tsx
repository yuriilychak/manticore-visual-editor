import { FunctionComponent } from 'react'
import type { CombinedFontPreview } from '../MainView/useCombinedFontPreview'

import PackCanvas from './PackCanvas'
import PackSizeBar from './PackSizeBar'

const PackView: FunctionComponent<{ font: CombinedFontPreview | null }> = ({ font }) => {
  return (
    <>
      <PackSizeBar />
      <PackCanvas font={font} />
    </>
  )
}

export default PackView

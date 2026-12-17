import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import ControllerBar from '../ControllerBar'
import type { CombinedFontPreview } from '../MainView/useCombinedFontPreview'

import PackCanvas from './PackCanvas'

const PackView: FunctionComponent<{ font: CombinedFontPreview | null }> = ({ font }) => {
  return (
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
      <PackCanvas font={font} />
      <ControllerBar />
    </Box>
  )
}

export default PackView

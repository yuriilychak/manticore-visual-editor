import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import ControllerBar from '../ControllerBar'
import type { CombinedFontPreview } from '../MainView/useCombinedFontPreview'

import PackCanvas from './PackCanvas'

const PackView: FunctionComponent<{ font: CombinedFontPreview | null; atlasIndex: number; atlasName: string }> = ({ font, atlasIndex, atlasName }) => {
  const atlas = font?.atlases[atlasIndex] ?? null
  return (
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
      <PackCanvas atlas={atlas} atlasName={atlasName} />
      <ControllerBar atlas={atlas} />
    </Box>
  )
}

export default PackView

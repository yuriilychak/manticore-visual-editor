import { FunctionComponent } from 'react'

import Box from '@mui/material/Box'

import ControllerBar from '../controller-bar'
import type { CombinedFontPreview } from '../main-view/use-combined-font-preview'

import PackCanvas from './pack-canvas'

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

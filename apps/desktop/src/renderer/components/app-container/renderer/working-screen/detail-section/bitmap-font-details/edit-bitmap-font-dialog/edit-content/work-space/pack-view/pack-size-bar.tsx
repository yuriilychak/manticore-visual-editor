import { MAX_ATLAS_SIZE } from '@bitmap-font/store/atlas-limits'
import type { CanvasSource } from '@bitmap-font/store/types'
import { FunctionComponent } from 'react'

import Box from '@mui/material/Box'

const PackSizeBar: FunctionComponent<{ atlas: CanvasSource | null }> = ({ atlas }) => {
  return (
    <Box
      sx={{
        flex: '0 0 auto',
        whiteSpace: 'nowrap',
        fontSize: '12px',
        color: '#fff',
      }}
    >
      {atlas
        ? `${atlas.width} x ${atlas.height} px ${atlas.width > MAX_ATLAS_SIZE ? 'required' : 'packed'}`
        : 'Calculating atlas…'}
    </Box>
  )
}

export default PackSizeBar

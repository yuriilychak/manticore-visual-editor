import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlas-limits'
import type { CanvasSource } from 'src/store/legend/types'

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

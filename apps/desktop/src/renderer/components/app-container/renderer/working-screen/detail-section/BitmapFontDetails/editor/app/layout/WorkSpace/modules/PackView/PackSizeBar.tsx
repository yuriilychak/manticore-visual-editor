import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import { useLayout } from 'src/store/legend'

const PackSizeBar: FunctionComponent = () => {
  const layout = useLayout()
  const { packWidth, packHeight } = layout

  return (
    <Box
      sx={{
        flex: '0 0 auto',
        whiteSpace: 'nowrap',
        fontSize: '12px',
        color: '#fff',
      }}
    >
      {packWidth} x {packHeight} px{' '}
      {packWidth > MAX_ATLAS_SIZE ? 'required' : 'packed'}
    </Box>
  )
}

export default PackSizeBar

import Box from '@mui/material/Box'
import LinearProgress from '@mui/material/LinearProgress'
import { useTheme } from '@mui/material/styles'
import { FunctionComponent } from 'react'
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlasLimits'
import { useIsPacking, useLayout } from 'src/store/legend'

const PackSizeBar: FunctionComponent = () => {
  const { palette } = useTheme()
  const isPacking = useIsPacking()
  const layout = useLayout()
  const { packWidth, packHeight } = layout

  return (
    <Box
      sx={{
        width: '100%',
        textAlign: 'center',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        fontSize: '12px',
        padding: '2px',
        animationDuration: '300ms',
        pointerEvents: 'none',
        position: 'relative',
        bgcolor: 'background.paper',
        color: palette.text.secondary,
      }}
    >
      {packWidth} x {packHeight} px{' '}
      {packWidth > MAX_ATLAS_SIZE ? 'required' : 'packed'}
      {isPacking ? (
        <LinearProgress
          sx={{
            position: 'absolute',
            left: 0,
            top: '100%',
            width: '100%',
          }}
        />
      ) : null}
    </Box>
  )
}

export default PackSizeBar

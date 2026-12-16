import Box from '@mui/material/Box'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'
import { FunctionComponent } from 'react'
import { setSharp, useFontResources, useFontSharp } from 'src/store/legend'

const FontSharp: FunctionComponent = () => {
  const sharp = useFontSharp()
  const fonts = useFontResources()
  const hasFont = fonts.length > 0

  const handleInput = (_event: Event, value: number | number[]): void => {
    setSharp(value as number)
  }

  return (
    <Box sx={{ minWidth: 0, ...(!hasFont ? { opacity: 0.5 } : {}) }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
        <Typography variant='body2'>Sharp</Typography>
        <Typography variant='body2'>{sharp}%</Typography>
      </Box>
      <Slider size='small' value={sharp} onChange={handleInput} disabled={!hasFont} />
    </Box>
  )
}

export default FontSharp

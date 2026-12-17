import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import Sidebar from 'src/app/components/Sidebar'
import FillConfig from 'src/app/layout/RightBar/components/FillConfig'
import ImageGlyphConfig from 'src/app/layout/RightBar/components/ImageGlyphConfig'
import InnerShadowConfig from 'src/app/layout/RightBar/components/InnerShadowConfig'
import ShadowConfig from 'src/app/layout/RightBar/components/ShadowConfig'
import StrokeConfig from 'src/app/layout/RightBar/components/StrokeConfig'

const RightBar: FunctionComponent = () => {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '300px', minHeight: 0, gap: '4px' }}>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar title='Style Config' width='100%'>
          <FillConfig />
          <StrokeConfig />
          <ShadowConfig />
          <InnerShadowConfig />
        </Sidebar>
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar title='Image Glyphs' width='100%'>
          <ImageGlyphConfig />
        </Sidebar>
      </Box>
    </Box>
  )
}

export default RightBar

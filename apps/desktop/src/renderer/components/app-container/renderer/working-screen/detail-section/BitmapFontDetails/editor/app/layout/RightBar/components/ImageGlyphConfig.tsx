import Box from '@mui/material/Box'
import { FunctionComponent } from 'react'
import ImageGlyphList from '../../WorkSpace/modules/ImageGlyphList'
import RightBarSection from './RightBarSection'

const ImageGlyphConfig: FunctionComponent = () => (
  <RightBarSection title='Image Glyphs'>
    <Box sx={{ p: 2 }}>
      <ImageGlyphList />
    </Box>
  </RightBarSection>
)

export default ImageGlyphConfig

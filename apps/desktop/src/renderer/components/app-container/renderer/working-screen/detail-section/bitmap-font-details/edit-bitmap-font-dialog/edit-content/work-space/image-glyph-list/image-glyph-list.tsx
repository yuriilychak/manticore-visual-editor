import { ensureImageGlyphCharacters, useImageGlyphs } from '@bitmap-font/store'
import { FunctionComponent, useEffect } from 'react'

import Box from '@mui/material/Box'

import ImageGlyph from './image-glyph'

const ImageGlyphList: FunctionComponent = () => {
  const imageGlyphs = useImageGlyphs()

  useEffect(() => {
    ensureImageGlyphCharacters()
  }, [imageGlyphs])

  return (
    <Box
      sx={{
        width: '100%',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 1,
      }}
    >
      {imageGlyphs.map((glyph, index) => (
        <ImageGlyph index={index} key={glyph.uid} />
      ))}
    </Box>
  )
}

export default ImageGlyphList

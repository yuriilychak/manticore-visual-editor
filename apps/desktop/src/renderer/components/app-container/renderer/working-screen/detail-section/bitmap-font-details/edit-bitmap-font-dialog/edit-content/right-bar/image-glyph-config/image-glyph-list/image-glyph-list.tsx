import { ensureImageGlyphCharacters, useImageGlyphs } from '@bitmap-font/store';
import { FC, useEffect } from 'react';

import Box from '@mui/material/Box';

import type { ImageListProps } from '../../../glyph-drafts';

import { ImageGlyph } from './image-glyph';

const ImageGlyphList: FC<ImageListProps> = ({ drafts, dispatch }) => {
  const imageGlyphs = useImageGlyphs();

  useEffect(() => {
    ensureImageGlyphCharacters();
  }, [imageGlyphs]);

  return (
    <Box
      sx={{
        width: '100%',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 1
      }}
    >
      {imageGlyphs.map((glyph, index) => (
        <ImageGlyph patch={drafts.get(glyph.uid)} dispatch={dispatch} index={index} key={glyph.uid} />
      ))}
    </Box>
  );
};

export default ImageGlyphList;

import { FunctionComponent, useMemo } from 'react'
import UnitField from 'src/app/components/UnitField'
import {
  getOpentype,
  setKerning,
  useFontSize,
  useGlyphForLetter,
  useGlyphKerning,
  useSelectLetter,
} from 'src/store/legend'

import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'

const PreviewKerning: FunctionComponent = () => {
  const { selectLetter, selectNextLetter } = useSelectLetter()
  const glyph = useGlyphForLetter(selectLetter)
  const fontSize = useFontSize()
  const currentKerning = useGlyphKerning(glyph?.letter, selectNextLetter)

  // Calculate the opentype kerning offset between the two letters
  const offset = useMemo(() => {
    if (glyph && selectNextLetter) {
      const opentype = getOpentype()
      if (opentype) {
        const fontScale = (1 / opentype.unitsPerEm) * fontSize
        const kerningValue = opentype.getKerningValue(
          opentype.charToGlyphIndex(glyph.letter),
          opentype.charToGlyphIndex(selectNextLetter),
        )
        return Math.round(kerningValue * fontScale)
      }
    }
    return 0
  }, [glyph, selectNextLetter, fontSize])

  // Handle kerning value change
  const handleChange = (value: number): void => {
    if (glyph) {
      const newKerningValue = value - offset
      setKerning(glyph.letter, selectNextLetter, newKerningValue)
    }
  }

  if (!glyph || !selectNextLetter) {
    return null
  }

  return (
    <>
      <Box paddingX={2} marginY={4}>
        <Typography>{`"${glyph.letter}" - "${selectNextLetter}" Kerning`}</Typography>
      </Box>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField label='Amount' value={currentKerning + offset} onChange={handleChange} />
      </Box>
    </>
  )
}

export default PreviewKerning

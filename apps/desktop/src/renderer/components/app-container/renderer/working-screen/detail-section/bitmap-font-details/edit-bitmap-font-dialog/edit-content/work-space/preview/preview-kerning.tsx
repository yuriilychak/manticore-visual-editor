import UnitField from '@bitmap-font/components/unit-field';
import { getOpentype, setKerning, useFontSize, useGlyphForLetter, useGlyphKerning } from '@bitmap-font/store';
import { type FC, memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import type { Selection } from '../reducer';

const PreviewKerning: FC<Selection> = ({ selectLetter, selectNextLetter }) => {
  const { t } = useTranslation();
  const glyph = useGlyphForLetter(selectLetter);
  const fontSize = useFontSize();
  const currentKerning = useGlyphKerning(glyph?.letter, selectNextLetter);

  // Calculate the opentype kerning offset between the two letters
  const offset = useMemo(() => {
    if (glyph && selectNextLetter) {
      const opentype = getOpentype();
      if (opentype) {
        const fontScale = (1 / opentype.unitsPerEm) * fontSize;
        const kerningValue = opentype.getKerningValue(
          opentype.charToGlyphIndex(glyph.letter),
          opentype.charToGlyphIndex(selectNextLetter)
        );
        return Math.round(kerningValue * fontScale);
      }
    }
    return 0;
  }, [glyph, selectNextLetter, fontSize]);

  // Handle kerning value change
  const handleChange = (value: number): void => {
    if (glyph) {
      const newKerningValue = value - offset;
      setKerning(glyph.letter, selectNextLetter, newKerningValue);
    }
  };

  if (!glyph || !selectNextLetter) {
    return null;
  }

  return (
    <>
      <Box paddingX={2} marginY={4}>
        <Typography>{t('bitmapFont.kerning', { letter: glyph.letter, next: selectNextLetter })}</Typography>
      </Box>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField id="amount" value={currentKerning + offset} onChange={handleChange} />
      </Box>
    </>
  );
};

export default memo(PreviewKerning);

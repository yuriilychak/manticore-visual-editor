import FieldGroup from '@bitmap-font/components/field-group';
import UnitField from '@bitmap-font/components/unit-field';
import { getOpentype, setKerning, useFontSize, useGlyphForLetter, useGlyphKerning } from '@bitmap-font/store';
import { type FC, memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Selection } from '../reducer';

const PreviewKerning: FC<Selection> = ({ selectLetter, selectNextLetter }) => {
  const { t } = useTranslation();
  const glyph = useGlyphForLetter(selectLetter);
  const fontSize = useFontSize();
  const currentKerning = useGlyphKerning(glyph?.letter, selectNextLetter);

  const font = getOpentype();
  const first = glyph?.letter;
  const [pair, setPair] = useState<{ font: typeof font; first: string; next: string; amount: number }>();
  useEffect(() => {
    const worker = window.manticore?.nativeFonts;
    if (!font || !('nativeId' in font) || !first || !selectNextLetter || !worker) return;
    let active = true;
    void worker
      .pairs({ font: font.nativeId, text: first + selectNextLetter, size: fontSize, start: 0, end: 1 })
      .then((rows) => {
        const amount = rows.find((row) => row.target === selectNextLetter.codePointAt(0))?.amount ?? 0;
        if (active) setPair({ font, first, next: selectNextLetter, amount });
      })
      .catch((error) => {
        if (active) console.error(error);
      });
    return () => {
      active = false;
    };
  }, [font, first, selectNextLetter, fontSize]);
  if (!glyph || !first || !selectNextLetter) return null;
  let offset = 0;
  if (font) {
    if ('nativeId' in font && (pair?.font !== font || pair.first !== first || pair.next !== selectNextLetter))
      return null;
    const amount =
      'nativeId' in font
        ? pair!.amount
        : font.getKerningValue(font.charToGlyphIndex(first), font.charToGlyphIndex(selectNextLetter));
    offset = Math.round((amount * fontSize) / font.unitsPerEm);
  }

  // Handle kerning value change
  const handleChange = (value: number): void => {
    if (glyph) {
      const newKerningValue = value - offset;
      setKerning(glyph.letter, selectNextLetter, newKerningValue);
    }
  };

  return (
    <FieldGroup title={t('bitmapFont.kerning', { letter: glyph.letter, next: selectNextLetter })}>
      <UnitField id="amount" value={currentKerning + offset} onChange={handleChange} />
    </FieldGroup>
  );
};

export default memo(PreviewKerning);

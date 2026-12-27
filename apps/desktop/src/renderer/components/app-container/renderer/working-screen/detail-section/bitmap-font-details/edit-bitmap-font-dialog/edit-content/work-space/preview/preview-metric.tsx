import FormAdjustMetric from '@bitmap-font/forms/form-adjust-metric';
import {
  findImageGlyphIndex,
  setGlyphAdjustMetric,
  setImageGlyphAdjustMetric,
  useGlyphForLetter
} from '@bitmap-font/store';
import type { MetricData } from '@snowb/font-engine';
import { type FC, memo } from 'react';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

const PreviewMetric: FC<{ selectLetter: string }> = ({ selectLetter }) => {
  const glyph = useGlyphForLetter(selectLetter);

  if (!glyph) return null;

  const handleMetricChange = (value: number, id: keyof MetricData) => {
    const patch = { [id]: value };
    if (glyph.type === 'image') {
      const index = findImageGlyphIndex(glyph.letter);
      if (index >= 0) setImageGlyphAdjustMetric(index, patch);
    } else {
      setGlyphAdjustMetric(glyph.letter, patch);
    }
  };

  return (
    <>
      <Box paddingX={2} marginY={4}>
        <Typography>{`"${glyph.letter}" Adjustment`}</Typography>
      </Box>
      <FormAdjustMetric value={glyph.adjustMetric} onChange={handleMetricChange} />
    </>
  );
};

export default memo(PreviewMetric);

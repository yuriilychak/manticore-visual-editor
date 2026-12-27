import UnitField from '@bitmap-font/components/unit-field';
import { sectionTitle } from '@bitmap-font/section-title';
import { setPreviewText, usePreviewText } from '@bitmap-font/store';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits';
import React, { type FC, memo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

interface PreviewTextProps {
  previewScale: number;
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  isDarkBg: boolean;
  onToggleBackground: () => void;
}

const PreviewText: FC<PreviewTextProps> = ({
  previewScale,
  fontSize,
  onFontSizeChange,
  isDarkBg,
  onToggleBackground
}) => {
  const { t } = useTranslation();
  const previewText = usePreviewText();
  const [composition, setComposition] = useState<string | null>(null);
  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (composition !== null) setComposition(event.target.value);
    else setPreviewText(event.target.value);
  };
  const handleCompositionStart = () => setComposition(previewText);
  const handleCompositionEnd = (event: React.CompositionEvent) => {
    setComposition(null);
    setPreviewText((event.target as HTMLTextAreaElement).value);
  };
  const changeSize = (size: number) =>
    onFontSizeChange(Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size))));

  return (
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
      <Box paddingX={2} marginY={1}>
        <Typography>{sectionTitle(t, 'preview')}</Typography>
      </Box>
      <Box sx={{ px: 2, mt: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: '0 0 82px' }}>
          <UnitField id="fontSize" value={fontSize} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={changeSize} />
        </Box>
        <Typography
          variant="caption"
          sx={{ minWidth: 38, textAlign: 'right', ml: 'auto' }}
        >{`${Math.round(previewScale * 100)}%`}</Typography>
        <Box
          component="button"
          type="button"
          aria-label={t('bitmapFont.togglePreviewBackground')}
          title={t('bitmapFont.togglePreviewBackground')}
          onClick={onToggleBackground}
          sx={{
            width: 24,
            height: 24,
            flex: '0 0 auto',
            borderRadius: '50%',
            border: '2px solid rgba(133, 133, 133, 0.7)',
            cursor: 'pointer',
            backgroundColor: isDarkBg ? '#272727' : '#ececec'
          }}
        />
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0, px: 2, mt: 2, mb: 1 }}>
        <TextField
          label={sectionTitle(t, 'glyphs')}
          size="small"
          margin="none"
          value={composition ?? previewText}
          fullWidth
          multiline
          variant="outlined"
          onChange={handleInput}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          sx={{
            flex: 1,
            '& .MuiInputBase-root': { height: '100%', alignItems: 'stretch' },
            '& textarea:not([aria-hidden])': { height: '100% !important', overflow: 'auto !important' }
          }}
          slotProps={{
            htmlInput: { spellCheck: false }
          }}
        />
      </Box>
    </Box>
  );
};

export default memo(PreviewText);

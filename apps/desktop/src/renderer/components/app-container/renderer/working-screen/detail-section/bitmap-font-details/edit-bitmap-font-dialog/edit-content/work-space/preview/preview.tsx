import { useGlyphDataVersion, useImageGlyphs, useOutputFont, usePreviewText } from '@bitmap-font/store';
import { type FC, memo, useCallback, useEffect, useRef } from 'react';

import Box from '@mui/material/Box';

import type { CombinedFontPreview } from '../main-view/use-combined-font-preview';
import type { PreviewControls } from '../reducer';

import PreviewCanvas from './preview-canvas';
import PreviewKerning from './preview-kerning';
import PreviewMetric from './preview-metric';
import PreviewText from './preview-text';

const Preview: FC<PreviewControls & { font: CombinedFontPreview | null; error: string | null }> = ({
  font,
  error,
  preview,
  selectLetter,
  selectNextLetter,
  dispatch,
  showBaselines,
  previewSize,
  isPreviewDark: isDarkBg
}) => {
  const outputFont = useOutputFont();
  const outputSize = outputFont.size;
  const fontSize = previewSize ?? outputSize;
  const setFontSize = useCallback((size: number) => dispatch({ type: 'preview-size', size }), [dispatch]);
  const toggleBackground = useCallback(() => dispatch({ type: 'toggle-preview-background' }), [dispatch]);
  const previewText = usePreviewText();
  useGlyphDataVersion();
  const imageGlyphs = useImageGlyphs();
  const hasExtraImageLine = imageGlyphs.some(
    (glyph) => glyph.selected && glyph.letter && !previewText.includes(glyph.letter)
  );
  const previewHeight = hasExtraImageLine
    ? Math.min(
        360,
        Math.max(
          160,
          Math.ceil(((previewText.split(/\r\n|\r|\n/).length + 1) * fontSize * outputFont.lineHeight) / outputSize + 24)
        )
      )
    : 160;

  const previousSize = useRef(outputSize);
  useEffect(() => {
    if (previousSize.current === outputSize) return;
    previousSize.current = outputSize;
    dispatch({ type: 'preview-size', size: null });
  }, [outputSize, dispatch]);

  return (
    <Box sx={{ display: 'flex', flex: `0 0 ${previewHeight}px`, minHeight: 0, bgcolor: 'background.paper' }}>
      <Box
        sx={{
          flex: '0 0 300px',
          minWidth: 0,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'auto',
          borderRight: 1,
          borderColor: 'divider'
        }}
      >
        <Box sx={{ display: 'flex', flex: 1, minHeight: '100%' }}>
          <PreviewText
            previewScale={preview.scale}
            fontSize={fontSize}
            onFontSizeChange={setFontSize}
            isDarkBg={isDarkBg}
            onToggleBackground={toggleBackground}
          />
        </Box>
        <PreviewMetric selectLetter={selectLetter} />
        <PreviewKerning selectLetter={selectLetter} selectNextLetter={selectNextLetter} />
      </Box>
      <PreviewCanvas
        dispatch={dispatch}
        preview={preview}
        showBaselines={showBaselines}
        selectLetter={selectLetter}
        selectNextLetter={selectNextLetter}
        font={font}
        error={error}
        fontSize={fontSize}
        isDarkBg={isDarkBg}
      />
    </Box>
  );
};

export default memo(Preview);

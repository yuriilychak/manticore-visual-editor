import { useGlyphDataVersion, useImageGlyphs, useOutputFont, usePreviewText } from '@bitmap-font/store'
import { FunctionComponent, useEffect, useState } from 'react'

import Box from '@mui/material/Box'

import type { CombinedFontPreview } from '../main-view/use-combined-font-preview'

import PreviewCanvas from './preview-canvas'
import PreviewKerning from './preview-kerning'
import PreviewMetric from './preview-metric'
import PreviewText from './preview-text'

const Preview: FunctionComponent<{ font: CombinedFontPreview | null; error: string | null }> = ({ font, error }) => {
  const outputFont = useOutputFont()
  const outputSize = outputFont.size
  const [fontSize, setFontSize] = useState(outputSize)
  const [isDarkBg, setIsDarkBg] = useState(false)
  const previewText = usePreviewText()
  useGlyphDataVersion()
  const imageGlyphs = useImageGlyphs()
  const hasExtraImageLine = imageGlyphs.some((glyph) => glyph.selected && glyph.letter && !previewText.includes(glyph.letter))
  const previewHeight = hasExtraImageLine
    ? Math.min(360, Math.max(160, Math.ceil((previewText.split(/\r\n|\r|\n/).length + 1) * fontSize * outputFont.lineHeight / outputSize + 24)))
    : 160

  useEffect(() => setFontSize(outputSize), [outputSize])

  return (
    <Box sx={{ display: 'flex', flex: `0 0 ${previewHeight}px`, minHeight: 0, bgcolor: 'background.paper' }}>
      <Box sx={{ flex: '0 0 300px', minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'auto', borderRight: 1, borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', flex: 1, minHeight: '100%' }}>
          <PreviewText
            fontSize={fontSize}
            onFontSizeChange={setFontSize}
            isDarkBg={isDarkBg}
            onToggleBackground={() => setIsDarkBg((current) => !current)}
          />
        </Box>
        <PreviewMetric />
        <PreviewKerning />
      </Box>
      <PreviewCanvas font={font} error={error} fontSize={fontSize} isDarkBg={isDarkBg} />
    </Box>
  )
}

export default Preview

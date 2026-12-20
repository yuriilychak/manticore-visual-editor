import Box from '@mui/material/Box'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import React, { FunctionComponent, useEffect, useState } from 'react'
import UnitField from 'src/app/components/UnitField'
import { setPreviewText, usePreviewScale, usePreviewText } from 'src/store/legend'
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from 'src/store/legend/fontSizeLimits'

interface PreviewTextProps {
  fontSize: number
  onFontSizeChange: (size: number) => void
  isDarkBg: boolean
  onToggleBackground: () => void
}

const PreviewText: FunctionComponent<PreviewTextProps> = ({ fontSize, onFontSizeChange, isDarkBg, onToggleBackground }) => {
  const previewText = usePreviewText()
  const previewScale = usePreviewScale()
  const [isIME, setIsIME] = useState(false)
  const [inputText, setInputText] = useState(previewText)

  // Sync inputText when previewText changes externally (e.g., project switch)
  useEffect(() => {
    setInputText(previewText)
  }, [previewText])

  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>): void => {
    const { value } = event.target
    if (isIME) {
      setInputText(value)
    } else {
      setInputText(value)
      if (value !== previewText) {
        setPreviewText(value)
      }
    }
  }

  const handleCompositionEnd = (): void => {
    setIsIME(false)
    if (inputText !== previewText) {
      setPreviewText(inputText)
    }
  }

  return (
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
      <Box paddingX={2} marginY={1}>
        <Typography>Preview</Typography>
      </Box>
      <Box sx={{ px: 2, mt: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: '0 0 82px' }}>
          <UnitField label='Font Size' value={fontSize} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={(size) => onFontSizeChange(Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size))))} />
        </Box>
        <Typography variant='caption' sx={{ minWidth: 38, textAlign: 'right', ml: 'auto' }}>{`${Math.round(previewScale * 100)}%`}</Typography>
        <Box
          component='button'
          type='button'
          aria-label='Toggle preview checkerboard background'
          title='Toggle preview checkerboard background'
          onClick={onToggleBackground}
          sx={{
            width: 24,
            height: 24,
            flex: '0 0 auto',
            borderRadius: '50%',
            border: '2px solid rgba(133, 133, 133, 0.7)',
            cursor: 'pointer',
            backgroundColor: isDarkBg ? '#272727' : '#ececec',
          }}
        />
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0, px: 2, mt: 2, mb: 1 }}>
        <TextField
          label='Glyphs'
          margin='none'
          value={isIME ? inputText : previewText}
          fullWidth
          multiline
          variant='outlined'
          onChange={handleInput}
          onCompositionStart={() => setIsIME(true)}
          onCompositionEnd={handleCompositionEnd}
          sx={{
            flex: 1,
            '& .MuiInputBase-root': { height: '100%', alignItems: 'stretch' },
            '& textarea:not([aria-hidden])': { height: '100% !important', overflow: 'auto !important' },
          }}
          slotProps={{
            htmlInput: { spellCheck: false },
          }}
        />
      </Box>
    </Box>
  )
}

export default PreviewText

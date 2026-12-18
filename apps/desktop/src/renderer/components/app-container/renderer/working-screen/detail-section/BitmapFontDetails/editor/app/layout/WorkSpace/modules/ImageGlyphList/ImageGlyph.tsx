import React, { FunctionComponent, useState } from 'react'
import UnitField from 'src/app/components/UnitField'
import { darkBgPixel } from 'src/app/theme/bgPixel'
import {
  removeImage,
  setImageGlyphAdjustMetric,
  setImageGlyphEffectFlags,
  setImageGlyphLetter,
  setImageGlyphScale,
  setImageGlyphSelected,
  useImageGlyph,
} from 'src/store/legend'
import { IMAGE_FILL, IMAGE_INNER_SHADOW, IMAGE_SHADOW, IMAGE_STROKE } from 'src/store/legend/imageGlyphEffects'

import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import Box from '@mui/material/Box'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

interface ImageGlyphProps {
  index: number
}

const ImageGlyph: FunctionComponent<ImageGlyphProps> = ({ index }) => {
  const glyph = useImageGlyph(index)
  const [isIME, setIsIME] = useState(false)
  const [inputValue, setInputValue] = useState(glyph?.letter || '')

  if (!glyph) {
    return null
  }

  const handleChangeGlyph = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const { value } = e.target
    if (isIME) {
      // During IME composition, only update local state
      setInputValue(value)
    } else {
      setImageGlyphLetter(index, value)
    }
  }

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>): void => {
    setIsIME(false)
    const letter = Array.from(e.currentTarget.value)[0] ?? ''
    setInputValue(letter)
    setImageGlyphLetter(index, letter)
  }

  const handleSelectChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setImageGlyphSelected(index, e.target.checked)
  }

  const handleDelete = (): void => {
    removeImage(index)
  }

  return (
    <Box
      component='fieldset'
      sx={{
        width: '100%',
        minWidth: 0,
        m: 0,
        p: 2,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
      }}
    >
      <Box component='legend' sx={{ pl: 0.5, maxWidth: '100%' }}>
        <Typography component='span' title={glyph.fileName || 'Image'} variant='body2' noWrap sx={{ display: 'inline-block', maxWidth: 'calc(100% - 36px)', verticalAlign: 'middle' }}>
          {glyph.fileName || 'Image'}
        </Typography>
        <IconButton aria-label={`Remove ${glyph.fileName || 'image'}`} size='small' onClick={handleDelete}>
          <DeleteOutlineIcon fontSize='small' />
        </IconButton>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1 }}>
        <Box sx={{ width: 64, height: 64, flex: '0 0 64px', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...darkBgPixel }}>
          <Box component='img' src={glyph.src} alt={glyph.fileName} sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2.5, pt: '6px' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'start', gap: 0.5, minWidth: 0 }}>
            <TextField
              fullWidth
              label='Char'
              margin='none'
              size='small'
              variant='outlined'
              value={isIME ? inputValue : glyph.letter}
              onFocus={(e) => e.target.select()}
              onChange={handleChangeGlyph}
              onCompositionEnd={handleCompositionEnd}
              onCompositionStart={() => setIsIME(true)}
              slotProps={{ htmlInput: { 'aria-label': 'Character' } }}
              sx={{
                minWidth: 0,
                '& .MuiOutlinedInput-root': { height: 24 },
                '& .MuiInputLabel-root': { fontSize: '0.75rem' },
                '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
                  transform: 'translate(9px, 4px) scale(1)',
                },
                '& .MuiInputBase-input': { boxSizing: 'border-box', height: 24, px: 1, py: 0, fontSize: '0.75rem' },
              }}
            />
            <UnitField label='X offset' unit='' value={glyph.adjustMetric.xOffset} onChange={(value) => setImageGlyphAdjustMetric(index, { xOffset: value })} />
            <UnitField label='Y offset' unit='' value={glyph.adjustMetric.yOffset} onChange={(value) => setImageGlyphAdjustMetric(index, { yOffset: value })} />
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <UnitField label='Scale' value={Math.round(glyph.scale * 100)} min={1} max={1000} unit='%' onChange={(value) => setImageGlyphScale(index, value / 100)} />
            <FormControlLabel
              control={<Switch checked={glyph.selected} size='small' onChange={handleSelectChange} />}
              label='Enabled'
              labelPlacement='start'
              sx={{ m: 0, gap: 0.5, flexShrink: 0, '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
            />
          </Box>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.5, mt: 2 }}>
        {([
          ['Fill', IMAGE_FILL],
          ['Stroke', IMAGE_STROKE],
          ['Shadow', IMAGE_SHADOW],
          ['Inner Shadow', IMAGE_INNER_SHADOW],
        ] as const).map(([label, flag]) => (
          <FormControlLabel
            key={flag}
            control={<Switch size='small' checked={Boolean(glyph.effectFlags & flag)} onChange={(event) => setImageGlyphEffectFlags(index, event.target.checked ? glyph.effectFlags | flag : glyph.effectFlags & ~flag)} />}
            label={label}
            labelPlacement='bottom'
            sx={{ m: 0, minWidth: 0, '& .MuiFormControlLabel-label': { fontSize: '0.7rem', whiteSpace: 'nowrap' } }}
          />
        ))}
      </Box>
    </Box>
  )
}

export default ImageGlyph

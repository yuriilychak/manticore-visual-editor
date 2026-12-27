import { DARK_CHECKERBOARD } from '@bitmap-font/checkerboard'
import UnitField from '@bitmap-font/components/unit-field'
import {
  applyImageGlyphConfig,
  type ImageGlyphConfig,
  removeImage,
  useImageGlyph,
} from '@bitmap-font/store'
import { registerPendingDraft } from '@bitmap-font/store/pending-drafts'
import { ImageEffectFlag } from '@snowb/font-engine'
import React, { FunctionComponent, useEffect, useState } from 'react'

import CheckIcon from '@mui/icons-material/Check'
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
  const [draft, setDraft] = useState<ImageGlyphConfig>(() => ({
    letter: glyph?.letter ?? '',
    selected: glyph?.pendingApply ? true : glyph?.selected ?? false,
    scale: glyph?.scale ?? 1,
    xOffset: glyph?.adjustMetric.xOffset ?? 0,
    yOffset: glyph?.adjustMetric.yOffset ?? 0,
    effectFlags: glyph?.effectFlags ?? 0,
  }))

  const handleChangeGlyph = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const letter = isIME ? e.target.value : Array.from(e.target.value)[0] ?? ''
    setDraft((previous) => ({ ...previous, letter }))
  }

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>): void => {
    setIsIME(false)
    const letter = Array.from(e.currentTarget.value)[0] ?? ''
    setDraft((previous) => ({ ...previous, letter }))
  }

  const handleSelectChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setDraft((previous) => ({ ...previous, selected: e.target.checked }))
  }

  const handleDelete = (): void => {
    removeImage(index)
  }

  const dirty = !!glyph && (glyph.pendingApply || draft.letter !== glyph.letter ||
    draft.selected !== glyph.selected || draft.scale !== glyph.scale ||
    draft.xOffset !== glyph.adjustMetric.xOffset || draft.yOffset !== glyph.adjustMetric.yOffset ||
    draft.effectFlags !== glyph.effectFlags)
  const canApply = dirty && Number.isFinite(draft.scale) && draft.scale >= 0.01 && draft.scale <= 10 &&
    Number.isFinite(draft.xOffset) && Number.isFinite(draft.yOffset)

  useEffect(() => {
    if (!canApply) return
    return registerPendingDraft(`image:${glyph?.uid ?? index}`, () => applyImageGlyphConfig(index, draft))
  }, [canApply, draft, glyph?.uid, index])

  if (!glyph) return null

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
      <Box component='legend' sx={{ pl: 0.5, width: '100%', display: 'flex', alignItems: 'center' }}>
        <Typography component='span' title={glyph.fileName || 'Image'} variant='body2' noWrap sx={{ flex: 1, minWidth: 0 }}>
          {glyph.fileName || 'Image'}
        </Typography>
        <IconButton aria-label={`Apply ${glyph.fileName || 'image'}`} title='Apply image changes' size='small' disabled={!canApply} onClick={() => applyImageGlyphConfig(index, draft)}>
          <CheckIcon fontSize='small' />
        </IconButton>
        <IconButton aria-label={`Remove ${glyph.fileName || 'image'}`} size='small' onClick={handleDelete}>
          <DeleteOutlineIcon fontSize='small' />
        </IconButton>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1 }}>
        <Box sx={{ width: 64, height: 64, flex: '0 0 64px', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...DARK_CHECKERBOARD }}>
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
              value={draft.letter}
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
            <UnitField label='X offset' unit='' value={draft.xOffset} onChange={(value) => setDraft((previous) => ({ ...previous, xOffset: value }))} />
            <UnitField label='Y offset' unit='' value={draft.yOffset} onChange={(value) => setDraft((previous) => ({ ...previous, yOffset: value }))} />
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <UnitField label='Scale' value={Math.round(draft.scale * 100)} min={1} max={1000} unit='%' onChange={(value) => setDraft((previous) => ({ ...previous, scale: value / 100 }))} />
            <FormControlLabel
              control={<Switch checked={draft.selected} size='small' onChange={handleSelectChange} />}
              label='Enabled'
              labelPlacement='start'
              sx={{ m: 0, gap: 0.5, flexShrink: 0, '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
            />
          </Box>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.5, mt: 2 }}>
        {([
          ['Fill', ImageEffectFlag.FILL],
          ['Outline', ImageEffectFlag.STROKE],
          ['Shadow', ImageEffectFlag.SHADOW],
          ['Inner Shadow', ImageEffectFlag.INNER_SHADOW],
        ] as const).map(([label, flag]) => (
          <FormControlLabel
            key={flag}
            control={<Switch size='small' checked={Boolean(draft.effectFlags & flag)} onChange={(event) => setDraft((previous) => ({ ...previous, effectFlags: event.target.checked ? previous.effectFlags | flag : previous.effectFlags & ~flag }))} />}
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

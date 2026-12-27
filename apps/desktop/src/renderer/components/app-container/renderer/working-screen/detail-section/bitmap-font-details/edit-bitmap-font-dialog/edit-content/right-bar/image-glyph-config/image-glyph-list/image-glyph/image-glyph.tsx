import UnitField from '@bitmap-font/components/unit-field';
import { STYLES } from '@bitmap-font/constants';
import { sectionTitle } from '@bitmap-font/section-title';
import { applyImageGlyphConfig, removeImage, useImageGlyph } from '@bitmap-font/store';
import { ImageEffectFlag } from '@snowb/font-engine';
import React, { type FC, memo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { imageFields, type ImageListProps, type ImagePatch } from '../../../../glyph-drafts';

import ImageGlyphThumbnail from './image-glyph-thumbnail';

type ImageGlyphProps = { index: number; patch?: ImagePatch; dispatch: ImageListProps['dispatch'] };
const ImageGlyph: FC<ImageGlyphProps> = ({ index, patch, dispatch }) => {
  const { t } = useTranslation();
  const glyph = useImageGlyph(index);
  const [isIME, setIME] = useState(false);
  if (!glyph) return null;
  const { uid } = glyph;
  const name = glyph.fileName || t('bitmapFont.image');
  const { base, draft, canApply } = imageFields(glyph, patch);
  const change = (patch: ImagePatch) => dispatch({ type: 'changeImage', uid, base, patch });
  const handleApply = () => {
    applyImageGlyphConfig(index, draft);
    dispatch({ type: 'clearImage', uid });
  };
  const handleDelete = () => {
    removeImage(index);
    dispatch({ type: 'clearImage', uid });
  };
  const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => event.target.select();
  const handleCompositionStart = () => setIME(true);
  const handleChangeGlyph = (event: React.ChangeEvent<HTMLInputElement>) =>
    change({ letter: isIME ? event.target.value : (Array.from(event.target.value)[0] ?? '') });
  const handleCompositionEnd = (event: React.CompositionEvent<HTMLInputElement>) => {
    setIME(false);
    change({ letter: Array.from(event.currentTarget.value)[0] ?? '' });
  };
  const handleSelectChange = (event: React.ChangeEvent<HTMLInputElement>) => change({ selected: event.target.checked });
  const changeMetric = (value: number, id: 'xOffset' | 'yOffset' | 'scale') =>
    change({ [id]: id === 'scale' ? value / 100 : value });
  const toggleEffect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const flag = Number(event.target.value);
    change({ effectFlags: event.target.checked ? draft.effectFlags | flag : draft.effectFlags & ~flag });
  };
  return (
    <Box
      component="fieldset"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        width: '100%',
        minWidth: 0,
        m: 0,
        p: 2,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1
      }}
    >
      <Box component="legend" sx={{ pl: 0.5, width: '100%', display: 'flex', alignItems: 'center' }}>
        <Typography component="span" title={name} variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {name}
        </Typography>
        <IconButton
          aria-label={t('bitmapFont.applyImage', { name })}
          title={t('bitmapFont.applyImageChanges')}
          size="small"
          disabled={!canApply}
          onClick={handleApply}
        >
          <CheckIcon sx={STYLES.actionIcon} />
        </IconButton>
        <IconButton aria-label={t('bitmapFont.removeImage', { name })} size="small" onClick={handleDelete}>
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1 }}>
        <ImageGlyphThumbnail source={glyph.source} fileName={glyph.fileName} />
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px', pt: '6px' }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              alignItems: 'start',
              gap: 0.5,
              minWidth: 0
            }}
          >
            <TextField
              fullWidth
              label={t('bitmapFont.char')}
              margin="none"
              size="small"
              variant="outlined"
              value={draft.letter}
              onFocus={handleFocus}
              onChange={handleChangeGlyph}
              onCompositionEnd={handleCompositionEnd}
              onCompositionStart={handleCompositionStart}
              slotProps={{ htmlInput: { 'aria-label': t('bitmapFont.character') } }}
              sx={{
                minWidth: 0,
                '& .MuiOutlinedInput-root': { height: 24 },
                '& .MuiInputLabel-root': { fontSize: '0.75rem' },
                '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
                  transform: 'translate(9px, 4px) scale(1)'
                },
                '& .MuiInputBase-input': { boxSizing: 'border-box', height: 24, px: 1, py: 0, fontSize: '0.75rem' }
              }}
            />
            <UnitField id="xOffset" unit="" value={draft.xOffset} onChange={changeMetric} />
            <UnitField id="yOffset" unit="" value={draft.yOffset} onChange={changeMetric} />
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <UnitField
              id="scale"
              value={Math.round(draft.scale * 100)}
              min={1}
              max={1000}
              unit="%"
              onChange={changeMetric}
            />
            <FormControlLabel
              control={<Switch checked={draft.selected} size="small" onChange={handleSelectChange} />}
              label={t('bitmapFont.enabled')}
              labelPlacement="start"
              sx={{ m: 0, gap: 0.5, flexShrink: 0, '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
            />
          </Box>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.5 }}>
        {(
          [
            ['fill', ImageEffectFlag.FILL],
            ['stroke', ImageEffectFlag.STROKE],
            ['shadow', ImageEffectFlag.SHADOW],
            ['innerShadow', ImageEffectFlag.INNER_SHADOW]
          ] as const
        ).map(([label, flag]) => (
          <FormControlLabel
            key={flag}
            control={
              <Switch size="small" checked={Boolean(draft.effectFlags & flag)} value={flag} onChange={toggleEffect} />
            }
            label={sectionTitle(t, label)}
            labelPlacement="bottom"
            sx={{
              m: 0,
              minWidth: 0,
              '& .MuiFormControlLabel-label': { fontSize: '0.7rem', textAlign: 'center', overflowWrap: 'anywhere' }
            }}
          />
        ))}
      </Box>
    </Box>
  );
};

export default memo(ImageGlyph);

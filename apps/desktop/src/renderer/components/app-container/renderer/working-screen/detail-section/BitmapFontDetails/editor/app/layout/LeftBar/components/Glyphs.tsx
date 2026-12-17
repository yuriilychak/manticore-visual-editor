import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import FormControlLabel from '@mui/material/FormControlLabel'
import IconButton from '@mui/material/IconButton'
import Slider from '@mui/material/Slider'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import React, { FunctionComponent, useEffect, useState } from 'react'
import UnitField from 'src/app/components/UnitField'
import {
  CHARSET_PRESETS,
  addGlyphGroup,
  removeGlyphGroup,
  setGlyphGroupText,
  updateGlyphGroup,
  useFontResources,
  useGlyphGroups,
  type GlyphGroup,
} from 'src/store/legend'

import ConfigSection from '../../../components/ConfigSection'
import GlyphFontSelect from './GlyphFontSelect'

const GlyphGroupFields: FunctionComponent<{ group: GlyphGroup }> = ({ group }) => {
  const [isIME, setIsIME] = useState(false)
  const [inputText, setInputText] = useState(group.text)

  useEffect(() => { if (!isIME) setInputText(group.text) }, [group.text, isIME])

  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>): void => {
    const value = event.target.value
    setInputText(value)
    if (!isIME) setGlyphGroupText(group.name, value)
  }

  const handleCompositionEnd = (event: React.CompositionEvent<HTMLDivElement>): void => {
    setIsIME(false)
    setGlyphGroupText(group.name, (event.target as HTMLTextAreaElement).value)
  }

  return (
    <Box
      component='fieldset'
      sx={{ mx: 2, my: 3, p: 2, minWidth: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}
    >
      <Box component='legend' sx={{ pl: 0.5 }}>
        <Typography component='span' variant='body2'>{group.name}</Typography>
        <IconButton size='small' aria-label={`Remove ${group.name} group`} disabled={group.name === 'Latin'} onClick={() => removeGlyphGroup(group.name)}>
          <DeleteOutlineIcon fontSize='small' />
        </IconButton>
      </Box>
      <FormControlLabel
        control={<Switch size='small' checked={group.useOwnAtlas} disabled={group.name === 'Latin'} onChange={(event) => updateGlyphGroup(group.name, { useOwnAtlas: event.target.checked })} />}
        label='Use own atlas'
        sx={{ mx: 0, mb: 2, '& .MuiFormControlLabel-label': { typography: 'body2' } }}
      />
      <GlyphFontSelect sourceIndex={group.fontSourceIndex} onChange={(fontSourceIndex) => updateGlyphGroup(group.name, { fontSourceIndex })} />
      <Box sx={{ my: 3, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
        <UnitField label='Font Size' value={group.size} min={1} max={255} onChange={(size) => updateGlyphGroup(group.name, { size })} />
        <UnitField label='Line Height' value={Math.round(group.lineHeight * group.size)} min={1} onChange={(height) => updateGlyphGroup(group.name, { lineHeight: height / group.size })} />
      </Box>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <Typography variant='body2'>Sharp</Typography>
          <Typography variant='body2'>{group.sharp}%</Typography>
        </Box>
        <Slider size='small' value={group.sharp} min={0} max={100} onChange={(_event, sharp) => updateGlyphGroup(group.name, { sharp: sharp as number })} />
      </Box>
      <TextField
        label='Characters'
        value={isIME ? inputText : group.text}
        fullWidth
        multiline
        rows={4}
        size='small'
        onChange={handleInput}
        onCompositionStart={() => setIsIME(true)}
        onCompositionEnd={handleCompositionEnd}
        sx={{
          '& .MuiInputLabel-root': { fontSize: '0.75rem' },
          '& .MuiInputBase-inputMultiline': { fontSize: '0.75rem' },
        }}
        slotProps={{ htmlInput: { spellCheck: false } }}
      />
    </Box>
  )
}

const Glyphs: FunctionComponent = () => {
  const groups = useGlyphGroups()
  const fonts = useFontResources()
  const names = groups.map((group) => group.name)

  return (
    <ConfigSection title='Glyphs'>
      <Box sx={{ px: 2, mt: 3 }}>
        <Autocomplete
          multiple
          freeSolo
          filterSelectedOptions
          sx={{
            '& .MuiInputLabel-root': { fontSize: '0.75rem' },
            '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
              transform: 'translate(9px, 4px) scale(1)',
            },
            '& .MuiOutlinedInput-root.MuiInputBase-sizeSmall': { minHeight: 24, py: 0 },
            '& .MuiAutocomplete-input': { fontSize: '0.75rem', py: '2px !important' },
            '& .MuiAutocomplete-tag': { my: '1px' },
          }}
          options={Object.keys(CHARSET_PRESETS)}
          value={names}
          renderTags={(selected, getTagProps) => selected.map((name, index) => {
            const tagProps = getTagProps({ index })
            return (
              <Chip
                size='small'
                label={name}
                {...tagProps}
                onDelete={name === 'Latin' ? undefined : tagProps.onDelete}
                key={name}
                sx={{
                  height: 18,
                  '& .MuiChip-label': { px: 0.75, fontSize: '0.7rem' },
                  '& .MuiChip-deleteIcon': { fontSize: 14, mr: 0.25 },
                }}
              />
            )
          })}
          onChange={(_event, selected) => {
            for (const name of names) if (name !== 'Latin' && !selected.includes(name)) removeGlyphGroup(name)
            for (const name of selected) if (!names.includes(name)) addGlyphGroup(name)
          }}
          renderInput={(params) => <TextField {...params} label='Charsets' placeholder='Add preset or custom group' size='small' />}
        />
        {fonts.length === 0 && <Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>Attach a font to render glyphs.</Typography>}
      </Box>
      {groups.map((group) => <GlyphGroupFields key={group.name} group={group} />)}
    </ConfigSection>
  )
}

export default Glyphs

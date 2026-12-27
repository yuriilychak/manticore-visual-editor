import PercentageField from '@bitmap-font/components/percentage-field'
import SwitchField from '@bitmap-font/components/switch-field'
import UnitField from '@bitmap-font/components/unit-field'
import {
  addGlyphGroup,
  applyGlyphGroup,
  CHARSET_PRESETS,
  type GlyphGroup,
  MAX_ADDITIONAL_CHARSETS,
  removeGlyphGroup,
  useFontResources,
  useGlyphGroups,
} from '@bitmap-font/store'
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits'
import { registerPendingDraft } from '@bitmap-font/store/pending-drafts'
import { FunctionComponent, useEffect, useRef, useState } from 'react'

import CheckIcon from '@mui/icons-material/Check'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import ConfigSection from '../components/config-section'

import CharactersField from './characters-field'
import GlyphFontSelect from './glyph-font-select'

type GlyphFieldChange =
  | [value: number, id: 'fontSize' | 'lineHeight' | 'sharp']
  | [value: string, id: 'characters']
  | [value: boolean, id: 'useOwnAtlas']

const GlyphGroupFields: FunctionComponent<{ group: GlyphGroup; focusOnAdd: boolean }> = ({ group, focusOnAdd }) => {
  const [draft, setDraft] = useState<GlyphGroup>(() => ({
    ...group,
    text: group.pendingApply ? CHARSET_PRESETS[group.name] ?? '' : group.text,
  }))
  const previousAppliedText = useRef(group.text)
  const fieldsetRef = useRef<HTMLFieldSetElement>(null)
  const charactersRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!focusOnAdd) return
    charactersRef.current?.focus({ preventScroll: true })
    fieldsetRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [focusOnAdd])

  useEffect(() => {
    const oldText = previousAppliedText.current
    previousAppliedText.current = group.text
    if (oldText !== group.text) {
      setDraft((current) => current.text === oldText ? { ...current, text: group.text } : current)
    }
  }, [group.text])

  const dirty = group.pendingApply || draft.text !== group.text ||
    draft.fontSourceIndex !== group.fontSourceIndex || draft.size !== group.size ||
    draft.lineHeight !== group.lineHeight || draft.sharp !== group.sharp ||
    draft.useOwnAtlas !== group.useOwnAtlas
  const canApply = dirty && Number.isFinite(draft.size) && draft.size >= MIN_FONT_SIZE && draft.size <= MAX_FONT_SIZE &&
    Number.isFinite(draft.lineHeight) && draft.lineHeight > 0 && Number.isFinite(draft.sharp)

  useEffect(() => {
    if (!canApply) return
    return registerPendingDraft(`group:${group.name}`, () => {
      const applied = applyGlyphGroup(group.name, draft)
      if (applied) setDraft(applied)
    })
  }, [canApply, draft, group.name])

  const handleFieldChange = (...[value, id]: GlyphFieldChange) => {
    setDraft((current) => {
      switch (id) {
        case 'fontSize':
          return { ...current, size: value }
        case 'lineHeight':
          return { ...current, lineHeight: value / Math.max(1, current.size) }
        case 'useOwnAtlas':
          return { ...current, useOwnAtlas: value }
        case 'characters':
          return { ...current, text: value }
        case 'sharp':
          return { ...current, sharp: value }
      }
    })
  }

  return (
    <Box
      component='fieldset'
      ref={fieldsetRef}
      sx={{ mx: 2, my: 3, p: 2, minWidth: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}
    >
      <Box component='legend' sx={{ pl: 0.5, width: '100%', display: 'flex', alignItems: 'center' }}>
        <Typography component='span' variant='body2' noWrap sx={{ flex: 1, minWidth: 0 }}>{group.name}</Typography>
        <IconButton size='small' aria-label={`Apply ${group.name} group`} title='Apply charset changes' disabled={!canApply} onClick={() => {
          const applied = applyGlyphGroup(group.name, draft)
          if (applied) setDraft(applied)
        }}>
          <CheckIcon fontSize='small' />
        </IconButton>
        <IconButton size='small' aria-label={`Remove ${group.name} group`} disabled={group.name === 'Latin'} onClick={() => removeGlyphGroup(group.name)}>
          <DeleteOutlineIcon fontSize='small' />
        </IconButton>
      </Box>
      <SwitchField
        id='useOwnAtlas'
        value={draft.useOwnAtlas}
        disabled={group.name === 'Latin'}
        onChange={handleFieldChange}
      />
      <GlyphFontSelect sourceIndex={draft.fontSourceIndex} onChange={(fontSourceIndex) => setDraft((current) => ({ ...current, fontSourceIndex }))} />
      <Box sx={{ my: 3, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
        <UnitField id='fontSize' value={draft.size} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={handleFieldChange} />
        <UnitField id='lineHeight' value={Math.round(draft.lineHeight * draft.size)} min={1} onChange={handleFieldChange} />
      </Box>
      <PercentageField id='sharp' value={draft.sharp} onChange={handleFieldChange} />
      <CharactersField
        id='characters'
        inputRef={charactersRef}
        pendingApply={group.pendingApply}
        value={draft.text}
        onChange={handleFieldChange}
      />
    </Box>
  )
}

const Glyphs: FunctionComponent = () => {
  const groups = useGlyphGroups()
  const fonts = useFontResources()
  const names = groups.map((group) => group.name)
  const atCharsetLimit = groups.filter((group) => group.name !== 'Latin').length >= MAX_ADDITIONAL_CHARSETS
  const [focusGroup, setFocusGroup] = useState<string | null>(null)

  return (
    <ConfigSection title='Glyphs'>
      <Box sx={{ px: 2, mt: 3 }}>
        <Autocomplete
          multiple
          freeSolo={!atCharsetLimit}
          filterSelectedOptions
          getOptionDisabled={() => atCharsetLimit}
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
            let remaining = MAX_ADDITIONAL_CHARSETS - names.filter((name) => name !== 'Latin' && selected.includes(name)).length
            for (const name of selected) {
              const trimmed = name.trim()
              if (!trimmed || names.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) continue
              if (remaining <= 0) break
              addGlyphGroup(trimmed)
              setFocusGroup(trimmed)
              remaining--
            }
          }}
          renderInput={(params) => <TextField {...params} label='Charsets'
            placeholder={atCharsetLimit ? 'Remove a charset to add another' : 'Select a preset or type a name and press Enter'}
            helperText={atCharsetLimit ? `Maximum ${MAX_ADDITIONAL_CHARSETS} additional charsets` : undefined} size='small' />}
        />
        {fonts.length === 0 && <Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>Attach a font to render glyphs.</Typography>}
      </Box>
      {groups.map((group) => <GlyphGroupFields key={group.name} group={group} focusOnAdd={group.name === focusGroup} />)}
    </ConfigSection>
  )
}

export default Glyphs

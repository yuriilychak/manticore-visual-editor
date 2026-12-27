import PercentageField from '@bitmap-font/components/percentage-field';
import SwitchField from '@bitmap-font/components/switch-field';
import UnitField from '@bitmap-font/components/unit-field';
import { applyGlyphGroup, CHARSET_PRESETS, type GlyphGroup, removeGlyphGroup } from '@bitmap-font/store';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits';
import { registerPendingDraft } from '@bitmap-font/store/pending-drafts';
import type { GlyphFont } from '@bitmap-font/types';
import { type FC, useCallback, useEffect, useRef, useState } from 'react';

import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import CharactersField from './characters-field';
import GlyphFontSelect from './glyph-font-select';

type GlyphFieldChange =
  | [value: number | null, id: 'fontSourceIndex']
  | [value: number, id: 'fontSize' | 'lineHeight' | 'sharp']
  | [value: string, id: 'characters']
  | [value: boolean, id: 'useOwnAtlas'];

type Props = { group: GlyphGroup; fonts: readonly GlyphFont[]; focusOnAdd: boolean };

const GlyphGroupFields: FC<Props> = ({ group, fonts, focusOnAdd }) => {
  const [draft, setDraft] = useState<GlyphGroup>(() => ({
    ...group,
    text: group.pendingApply ? (CHARSET_PRESETS[group.name] ?? '') : group.text
  }));
  const previousAppliedText = useRef(group.text);
  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  const charactersRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!focusOnAdd) return;
    charactersRef.current?.focus({ preventScroll: true });
    fieldsetRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [focusOnAdd]);

  useEffect(() => {
    const oldText = previousAppliedText.current;
    previousAppliedText.current = group.text;
    if (oldText !== group.text) {
      setDraft((current) => (current.text === oldText ? { ...current, text: group.text } : current));
    }
  }, [group.text]);

  const dirty =
    group.pendingApply ||
    draft.text !== group.text ||
    draft.fontSourceIndex !== group.fontSourceIndex ||
    draft.size !== group.size ||
    draft.lineHeight !== group.lineHeight ||
    draft.sharp !== group.sharp ||
    draft.useOwnAtlas !== group.useOwnAtlas;
  const canApply =
    dirty &&
    Number.isFinite(draft.size) &&
    draft.size >= MIN_FONT_SIZE &&
    draft.size <= MAX_FONT_SIZE &&
    Number.isFinite(draft.lineHeight) &&
    draft.lineHeight > 0 &&
    Number.isFinite(draft.sharp);

  const handleApply = useCallback(() => {
    const applied = applyGlyphGroup(group.name, draft);
    if (applied) setDraft(applied);
  }, [draft, group.name]);

  useEffect(() => {
    if (!canApply) return;
    return registerPendingDraft(`group:${group.name}`, handleApply);
  }, [canApply, group.name, handleApply]);

  const handleRemove = () => removeGlyphGroup(group.name);

  const handleFieldChange = (...[value, id]: GlyphFieldChange) => {
    setDraft((current) => {
      switch (id) {
        case 'fontSourceIndex':
          return { ...current, fontSourceIndex: value };
        case 'fontSize':
          return { ...current, size: value };
        case 'lineHeight':
          return { ...current, lineHeight: value / Math.max(1, current.size) };
        case 'useOwnAtlas':
          return { ...current, useOwnAtlas: value };
        case 'characters':
          return { ...current, text: value };
        case 'sharp':
          return { ...current, sharp: value };
      }
    });
  };

  return (
    <Box
      component="fieldset"
      ref={fieldsetRef}
      sx={{ mx: 2, my: 3, p: 2, minWidth: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}
    >
      <Box component="legend" sx={{ pl: 0.5, width: '100%', display: 'flex', alignItems: 'center' }}>
        <Typography component="span" variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {group.name}
        </Typography>
        <IconButton
          size="small"
          aria-label={`Apply ${group.name} group`}
          title="Apply charset changes"
          disabled={!canApply}
          onClick={handleApply}
        >
          <CheckIcon fontSize="small" />
        </IconButton>
        <IconButton
          size="small"
          aria-label={`Remove ${group.name} group`}
          disabled={group.name === 'Latin'}
          onClick={handleRemove}
        >
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      </Box>
      <SwitchField
        id="useOwnAtlas"
        value={draft.useOwnAtlas}
        disabled={group.name === 'Latin'}
        onChange={handleFieldChange}
      />
      <GlyphFontSelect fonts={fonts} id="fontSourceIndex" value={draft.fontSourceIndex} onChange={handleFieldChange} />
      <Box sx={{ my: 3, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
        <UnitField
          id="fontSize"
          value={draft.size}
          min={MIN_FONT_SIZE}
          max={MAX_FONT_SIZE}
          onChange={handleFieldChange}
        />
        <UnitField
          id="lineHeight"
          value={Math.round(draft.lineHeight * draft.size)}
          min={1}
          onChange={handleFieldChange}
        />
      </Box>
      <PercentageField id="sharp" value={draft.sharp} onChange={handleFieldChange} />
      <CharactersField
        id="characters"
        inputRef={charactersRef}
        pendingApply={group.pendingApply}
        value={draft.text}
        onChange={handleFieldChange}
      />
    </Box>
  );
};

export default GlyphGroupFields;

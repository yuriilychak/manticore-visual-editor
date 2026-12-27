import PercentageField from '@bitmap-font/components/percentage-field';
import SwitchField from '@bitmap-font/components/switch-field';
import UnitField from '@bitmap-font/components/unit-field';
import { STYLES } from '@bitmap-font/constants';
import { applyGlyphGroup, type GlyphGroup, removeGlyphGroup } from '@bitmap-font/store';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits';
import type { GlyphFont } from '@bitmap-font/types';
import { type Dispatch, type FC, memo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { charsetLabel } from '../../../charset-label';
import { type GroupAction, groupFields, type GroupPatch } from '../../../glyph-drafts';

import CharactersField from './characters-field';
import GlyphFontSelect from './glyph-font-select';

type GlyphFieldChange =
  | [value: number | null, id: 'fontSourceIndex']
  | [value: number, id: 'fontSize' | 'lineHeight' | 'sharp']
  | [value: string, id: 'characters']
  | [value: boolean, id: 'useOwnAtlas'];

type Props = {
  patch?: GroupPatch;
  dispatch: Dispatch<GroupAction>;
  group: GlyphGroup;
  fonts: readonly GlyphFont[];
  focusOnAdd: boolean;
};

const GlyphGroupFields: FC<Props> = ({ patch, dispatch, group, fonts, focusOnAdd }) => {
  const { t } = useTranslation();
  const name = charsetLabel(t, group.name);
  const { base, draft, canApply } = groupFields(group, patch);
  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  const charactersRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!focusOnAdd) return;
    charactersRef.current?.focus({ preventScroll: true });
    fieldsetRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [focusOnAdd]);

  const handleApply = () => {
    if (applyGlyphGroup(group.name, draft)) dispatch({ type: 'clearGroup', name: group.name });
  };
  const handleRemove = () => {
    removeGlyphGroup(group.name);
    dispatch({ type: 'clearGroup', name: group.name });
  };
  const handleFieldChange = (...[value, id]: GlyphFieldChange) => {
    const change = (patch: GroupPatch) => dispatch({ type: 'changeGroup', name: group.name, base, patch });
    switch (id) {
      case 'fontSourceIndex':
        return change({ fontSourceIndex: value });
      case 'fontSize':
        return change({ size: value });
      case 'lineHeight':
        return change({ lineHeight: value / Math.max(1, draft.size) });
      case 'useOwnAtlas':
        return change({ useOwnAtlas: value });
      case 'characters':
        return change({ text: value });
      case 'sharp':
        return change({ sharp: value });
    }
  };

  return (
    <Box
      component="fieldset"
      ref={fieldsetRef}
      sx={{ mx: 2, my: 3, p: 2, minWidth: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}
    >
      <Box component="legend" sx={{ pl: 0.5, width: '100%', display: 'flex', alignItems: 'center' }}>
        <Typography component="span" variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {name}
        </Typography>
        <IconButton
          size="small"
          aria-label={t('bitmapFont.applyGroup', { name })}
          title={t('bitmapFont.applyCharset')}
          disabled={!canApply}
          onClick={handleApply}
        >
          <CheckIcon sx={STYLES.actionIcon} />
        </IconButton>
        <IconButton
          size="small"
          aria-label={t('bitmapFont.removeGroup', { name })}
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

export default memo(GlyphGroupFields);

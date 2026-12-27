import { CHARSET_PRESETS, type GlyphGroup, MAX_ADDITIONAL_CHARSETS } from '@bitmap-font/store';
import type { GlyphsProps } from '@bitmap-font/types';
import { type FC, memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import Autocomplete, { type AutocompleteProps } from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { charsetLabel } from '../../charset-label';
import ConfigSection from '../../components/config-section';

import { GlyphGroupFields } from './glyph-group-fields';

type CharsetAutocompleteProps = AutocompleteProps<string, true, false, boolean>;

const Glyphs: FC<GlyphsProps> = ({
  drafts,
  dispatch,
  groups,
  names,
  fonts,
  atCharsetLimit,
  focusGroup,
  getOptionDisabled,
  onChange
}) => {
  const { t } = useTranslation();
  const attachedFonts = useMemo(
    () => [...fonts].sort((a, b) => (a.sourceIndex ?? Infinity) - (b.sourceIndex ?? Infinity)),
    [fonts]
  );

  const getOptionLabel = (name: string) => charsetLabel(t, name);
  const renderTags: CharsetAutocompleteProps['renderTags'] = (selected, getTagProps) =>
    selected.map((name, index) => {
      const tagProps = getTagProps({ index });
      return (
        <Chip
          size="small"
          label={charsetLabel(t, name)}
          {...tagProps}
          onDelete={name === 'Latin' ? undefined : tagProps.onDelete}
          key={name}
          sx={{
            height: 18,
            '& .MuiChip-label': { px: 0.75, fontSize: '0.7rem' },
            '& .MuiChip-deleteIcon': { fontSize: 14, mr: 0.25 }
          }}
        />
      );
    });

  const renderInput: CharsetAutocompleteProps['renderInput'] = (params) => (
    <TextField
      {...params}
      label={t('bitmapFont.charsets')}
      placeholder={t(atCharsetLimit ? 'bitmapFont.charsetLimitPlaceholder' : 'bitmapFont.charsetPlaceholder')}
      helperText={atCharsetLimit ? t('bitmapFont.charsetLimitHelp', { limit: MAX_ADDITIONAL_CHARSETS }) : undefined}
      size="small"
    />
  );

  const renderGroup = (group: GlyphGroup) => (
    <GlyphGroupFields
      patch={drafts.get(group.name)}
      dispatch={dispatch}
      key={group.name}
      group={group}
      fonts={attachedFonts}
      focusOnAdd={group.name === focusGroup}
    />
  );

  return (
    <ConfigSection section="glyphs">
      <Box sx={{ px: 2, py: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Autocomplete
          multiple
          getOptionLabel={getOptionLabel}
          clearText={t('bitmapFont.clear')}
          closeText={t('common.close')}
          openText={t('bitmapFont.open')}
          noOptionsText={t('bitmapFont.noOptions')}
          freeSolo={!atCharsetLimit}
          filterSelectedOptions
          getOptionDisabled={getOptionDisabled}
          sx={{
            '& .MuiInputLabel-root': { fontSize: '0.75rem' },
            '& .MuiInputLabel-sizeSmall:not(.MuiInputLabel-shrink)': {
              transform: 'translate(9px, 4px) scale(1)'
            },
            '& .MuiOutlinedInput-root.MuiInputBase-sizeSmall': { minHeight: 24, py: 0 },
            '& .MuiAutocomplete-input': { fontSize: '0.75rem', py: '2px !important' },
            '& .MuiAutocomplete-tag': { my: '1px' }
          }}
          options={Object.keys(CHARSET_PRESETS)}
          value={names}
          renderTags={renderTags}
          onChange={onChange}
          renderInput={renderInput}
        />
        {fonts.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {t('bitmapFont.attachFontToRenderGlyphs')}
          </Typography>
        )}
        {groups.map(renderGroup)}
      </Box>
    </ConfigSection>
  );
};

export default memo(Glyphs);

import { isAssetName } from '@manticore/project/validation';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import AddRounded from '@mui/icons-material/AddRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import ClearRounded from '@mui/icons-material/ClearRounded';
import DriveFileRenameOutlineRounded from '@mui/icons-material/DriveFileRenameOutlineRounded';
import { Autocomplete, IconButton, InputAdornment, TextField } from '@mui/material';

import AnimationIcon from '../../../../../../custom-icons/animation-icon';
import CharacterIcon from '../../../../../../custom-icons/character-icon';
import SkinIcon from '../../../../../../custom-icons/skin-icon';

import type { SpriteCategory } from './types';

const SPRITE_CATEGORY_ICON = {
  animation: AnimationIcon,
  character: CharacterIcon,
  skin: SkinIcon
};

type SpriteCategorySelectProps = {
  category: SpriteCategory;
  disabled?: boolean;
  editing: boolean;
  inputValue: string;
  onCancelEdit: (category: SpriteCategory) => void;
  onEdit: (category: SpriteCategory) => void;
  onInputChange: (category: SpriteCategory, value: string) => void;
  onSaveEdit: (category: SpriteCategory, value: string) => void;
  onValueChange: (category: SpriteCategory, value: string | null) => void;
  options: readonly string[];
  value: string | null;
};

const SpriteCategorySelect = ({
  category,
  disabled,
  editing,
  inputValue,
  onCancelEdit,
  onEdit,
  onInputChange,
  onSaveEdit,
  onValueChange,
  options,
  value
}: SpriteCategorySelectProps) => {
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  const name = inputValue.trim();
  const valid = Boolean(name) && isAssetName(inputValue);
  const canSubmit = valid && !options.includes(name);
  const canSaveEdit = Boolean(value) && valid && name !== value && !options.includes(name);
  const CategoryIcon = SPRITE_CATEGORY_ICON[category];

  return (
    <Autocomplete
      freeSolo
      disabled={disabled}
      inputValue={inputValue}
      onChange={editing ? undefined : (_event, nextValue) => {
        if (!nextValue || (nextValue.trim() && isAssetName(nextValue))) onValueChange(category, nextValue);
      }}
      onFocus={() => setFocused(true)}
      onInputChange={(_event, nextValue) => onInputChange(category, nextValue)}
      onBlur={() => setFocused(false)}
      options={options}
      size="small"
      sx={{
        '& .MuiAutocomplete-clearIndicator': { display: editing ? 'none' : undefined, p: 0.25 },
        '& .MuiAutocomplete-clearIndicator .MuiSvgIcon-root, & .MuiAutocomplete-popupIndicator .MuiSvgIcon-root': {
          fontSize: 16
        },
        '& .MuiAutocomplete-popupIndicator': { p: 0.25 },
        flex: 1
      }}
      value={value}
      renderInput={(params) => (
        <TextField
          {...params}
          error={Boolean(inputValue) && !valid}
          helperText={inputValue && !valid ? t('details.invalidSpriteName') : undefined}
          label={t(`details.spritesheet${category[0]!.toUpperCase()}${category.slice(1)}`)}
          size="small"
          slotProps={{
            input: {
              ...params.InputProps,
              startAdornment: (
                <>
                  <InputAdornment position="start">
                    <CategoryIcon sx={{ fontSize: 16 }} />
                  </InputAdornment>
                  {params.InputProps.startAdornment}
                </>
              ),
              endAdornment: (
                <>
                  {editing ? (
                    <>
                      <IconButton
                        aria-label={t('common.apply')}
                        disabled={!canSaveEdit}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onSaveEdit(category, name)}
                        size="small"
                        sx={{ p: 0.25 }}
                      >
                        <CheckRounded sx={{ fontSize: 16 }} />
                      </IconButton>
                      <IconButton
                        aria-label={t('common.cancel')}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onCancelEdit(category)}
                        size="small"
                        sx={{ p: 0.25 }}
                      >
                        <ClearRounded sx={{ fontSize: 16 }} />
                      </IconButton>
                    </>
                  ) : (
                    <>
                      {canSubmit && (
                        <IconButton
                          aria-label={t('details.addSpritesheetCategory')}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => onValueChange(category, name)}
                          size="small"
                          sx={{ p: 0.25 }}
                        >
                          <AddRounded sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                      {focused && value && !canSubmit && (
                        <IconButton
                          aria-label={t('common.rename')}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => onEdit(category)}
                          size="small"
                          sx={{ p: 0.25 }}
                        >
                          <DriveFileRenameOutlineRounded sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                    </>
                  )}
                  {params.InputProps.endAdornment}
                </>
              )
            }
          }}
        />
      )}
    />
  );
};

export default memo(SpriteCategorySelect);

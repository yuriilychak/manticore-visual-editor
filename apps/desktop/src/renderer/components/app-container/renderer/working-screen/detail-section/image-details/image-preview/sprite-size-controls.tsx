import type { ProjectImageInfo, ProjectImageSpriteSize, ProjectImageSpriteSizeMode } from '@manticore/project';
import { type ChangeEvent, type FC, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Checkbox, FormControl, FormControlLabel, FormLabel, Radio, RadioGroup, TextField } from '@mui/material';

type CustomSizeValues = Record<'height' | 'offsetX' | 'offsetY' | 'width', string>;

type SpriteSizeControlsProps = {
  disabled: boolean;
  imageInfo: ProjectImageInfo;
  multiple: boolean;
  onChange: (imageInfo: ProjectImageInfo) => void;
  sourceHeight: number;
  sourceWidth: number;
  spriteOffsetX: number;
  spriteOffsetY: number;
};

const modes: readonly ProjectImageSpriteSizeMode[] = ['real', 'cropped', 'mesh', 'custom'];

const toCustomValues = (
  spriteSize: ProjectImageSpriteSize,
  defaults: CustomSizeValues,
  multiple: boolean
): CustomSizeValues => {
  if (multiple) return { height: '', offsetX: '', offsetY: '', width: '' };
  return {
    height: spriteSize.height?.toString() ?? defaults.height,
    offsetX: spriteSize.offsetX?.toString() ?? defaults.offsetX,
    offsetY: spriteSize.offsetY?.toString() ?? defaults.offsetY,
    width: spriteSize.width?.toString() ?? defaults.width
  };
};

const toSpriteSize = (mode: ProjectImageSpriteSizeMode, values: CustomSizeValues): ProjectImageSpriteSize => {
  if (mode !== 'custom') return { mode };
  const numberAt = (key: keyof CustomSizeValues) => (values[key] === '' ? undefined : Number(values[key]));
  return {
    height: numberAt('height'),
    mode,
    offsetX: numberAt('offsetX'),
    offsetY: numberAt('offsetY'),
    width: numberAt('width')
  };
};

const SpriteSizeControls: FC<SpriteSizeControlsProps> = ({
  disabled,
  imageInfo,
  multiple,
  onChange,
  sourceHeight,
  sourceWidth,
  spriteOffsetX,
  spriteOffsetY
}) => {
  const { t } = useTranslation();
  const defaults = {
    height: String(sourceHeight),
    offsetX: String(spriteOffsetX),
    offsetY: String(spriteOffsetY),
    width: String(sourceWidth)
  };
  const [mode, setMode] = useState<ProjectImageSpriteSizeMode>(imageInfo.spriteSize.mode);
  const [values, setValues] = useState<CustomSizeValues>(() =>
    toCustomValues(imageInfo.spriteSize, defaults, multiple)
  );

  const changeVisibility = (event: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...imageInfo, internal: event.target.checked });
  };
  const changeMode = ({ target }: ChangeEvent<HTMLInputElement>) => {
    const nextMode = target.value as ProjectImageSpriteSizeMode;
    const nextValues = nextMode === 'custom' && multiple ? { height: '', offsetX: '', offsetY: '', width: '' } : values;
    setMode(nextMode);
    setValues(nextValues);
    onChange({ ...(!multiple && imageInfo), spriteSize: toSpriteSize(nextMode, nextValues) });
  };

  const changeValue =
    (key: keyof CustomSizeValues) =>
    ({ target }: ChangeEvent<HTMLInputElement>) => {
      setValues((current) => ({ ...current, [key]: target.value }));
    };

  const saveCustomSize = () => onChange({ ...(!multiple && imageInfo), spriteSize: toSpriteSize('custom', values) });

  return (
    <FormControl component="fieldset" disabled={disabled} sx={{ px: 1, pb: 1 }}>
      {!multiple && (
        <FormControlLabel
          control={<Checkbox checked={imageInfo.internal ?? true} onChange={changeVisibility} />}
          label={t('details.internalSprite')}
        />
      )}
      <FormLabel component="legend">{t('details.spriteSize')}</FormLabel>
      <RadioGroup aria-label={t('details.spriteSize')} onChange={changeMode} row value={mode}>
        {modes.map((item) => (
          <FormControlLabel
            control={<Radio size="small" />}
            key={item}
            label={t(`details.spriteSize${item[0].toUpperCase()}${item.slice(1)}`)}
            value={item}
          />
        ))}
      </RadioGroup>
      {mode === 'custom' && (
        <Box display="grid" gap={1} gridTemplateColumns="repeat(2, minmax(0, 1fr))">
          {(['width', 'height', 'offsetX', 'offsetY'] as const).map((key) => (
            <TextField
              inputProps={key === 'width' || key === 'height' ? { min: 1 } : undefined}
              key={key}
              label={t(`details.spriteSize${key[0].toUpperCase()}${key.slice(1)}`)}
              onBlur={saveCustomSize}
              onChange={changeValue(key)}
              size="small"
              type="number"
              value={values[key]}
            />
          ))}
        </Box>
      )}
    </FormControl>
  );
};

export default SpriteSizeControls;

import UnitField from '@bitmap-font/components/unit-field';
import FormFill from '@bitmap-font/forms/form-fill';
import { applyEffect } from '@bitmap-font/store/effect-drafts';
import { type ChangeEvent, type FC, memo } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';

import type { EffectProps } from '../../effects';

import { RightBarSection } from '../right-bar-section';
import { useFillFields } from '../use-fill-fields';

const RADIO_LABEL_SX = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } };

const StrokeConfig: FC<EffectProps<'stroke'>> = ({ draft, dispatch }) => {
  const { t } = useTranslation();
  const fields = useFillFields('stroke', dispatch);
  const handleApply = () => applyEffect(draft, dispatch);
  const { enabled: useStrokeValue, value: stroke } = draft;
  const toggle = () => dispatch({ type: 'enableEffect', key: 'stroke', enabled: !useStrokeValue });
  const changeStroke = (input: number | ChangeEvent<HTMLInputElement>, fieldOrValue: string | boolean) => {
    // UnitField sends (value, id). MUI sends (event, value).
    const [id, value] = typeof input === 'number' ? [fieldOrValue, input] : [input.target.name, fieldOrValue];
    if (id === 'width' || id === 'scaleWithFont' || id === 'lineCap' || id === 'lineJoin') {
      dispatch({ type: 'changeStroke', patch: { [id]: value } });
    }
  };
  const { width, lineJoin, lineCap, type, color, gradient, patternTexture } = stroke;

  return (
    <RightBarSection
      enabled={useStrokeValue}
      onApply={handleApply}
      applyDisabled={!draft.dirty}
      section={draft.key}
      onToggle={toggle}
    >
      <Box
        sx={
          useStrokeValue
            ? {}
            : {
                opacity: 0.3,
                pointerEvents: 'none'
              }
        }
      >
        <Box sx={{ px: 2, my: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <UnitField id="width" value={width ?? 0} disabled={!useStrokeValue} min={0} onChange={changeStroke} />
          <FormControlLabel
            control={
              <Switch name="scaleWithFont" size="small" checked={stroke.scaleWithFont} onChange={changeStroke} />
            }
            label={t('bitmapFont.scale')}
            title={t('bitmapFont.scaleStroke')}
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant="body2">{t('bitmapFont.lineCap')}</Typography>
          <RadioGroup
            row
            aria-label={t('bitmapFont.strokeLineCap')}
            name="lineCap"
            value={lineCap}
            onChange={changeStroke}
          >
            <FormControlLabel
              value="butt"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.butt')}
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="round"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.round')}
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="square"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.square')}
              sx={RADIO_LABEL_SX}
            />
          </RadioGroup>
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant="body2">{t('bitmapFont.lineJoin')}</Typography>
          <RadioGroup
            row
            aria-label={t('bitmapFont.strokeLineJoin')}
            name="lineJoin"
            value={lineJoin}
            onChange={changeStroke}
          >
            <FormControlLabel
              value="miter"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.miter')}
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="round"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.round')}
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="bevel"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label={t('bitmapFont.bevel')}
              sx={RADIO_LABEL_SX}
            />
          </RadioGroup>
        </Box>
        <FormFill
          type={type}
          radioLabel={t('bitmapFont.fillType')}
          radioGroupName="stroke-fill-type"
          color={color}
          gradient={gradient}
          patternTexture={patternTexture}
          {...fields}
        />
      </Box>
    </RightBarSection>
  );
};

export default memo(StrokeConfig);

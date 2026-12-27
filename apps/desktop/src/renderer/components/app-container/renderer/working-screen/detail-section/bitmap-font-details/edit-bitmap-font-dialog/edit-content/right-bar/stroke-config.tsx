import UnitField from '@bitmap-font/components/unit-field';
import FormFill from '@bitmap-font/forms/form-fill';
import { applyEffect } from '@bitmap-font/store/effect-drafts';
import { type FC, memo, type SyntheticEvent } from 'react';

import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';

import type { EffectProps } from '../effects';

import RightBarSection from './right-bar-section';
import { useFillFields } from './use-fill-fields';
const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();
const RADIO_LABEL_SX = { mr: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } };

const StrokeConfig: FC<EffectProps<'stroke'>> = ({ draft, dispatch }) => {
  const fields = useFillFields('stroke', dispatch);
  const handleApply = () => applyEffect(draft, dispatch);
  const { enabled: useStrokeValue, value: stroke } = draft;
  const toggle = () => dispatch({ type: 'enableEffect', key: 'stroke', enabled: !useStrokeValue });
  const changeWidth = (width: number) => dispatch({ type: 'changeStroke', patch: { width } });
  const toggleScale = () => dispatch({ type: 'changeStroke', patch: { scaleWithFont: !stroke.scaleWithFont } });
  const changeCap = (_: unknown, value: string) =>
    dispatch({ type: 'changeStroke', patch: { lineCap: value as CanvasLineCap } });
  const changeJoin = (_: unknown, value: string) =>
    dispatch({ type: 'changeStroke', patch: { lineJoin: value as CanvasLineJoin } });
  const { width, lineJoin, lineCap, type, color, gradient, patternTexture } = stroke;

  return (
    <RightBarSection
      enabled={useStrokeValue}
      onApply={handleApply}
      applyDisabled={!draft.dirty}
      applyLabel="Outline"
      title={
        <FormControlLabel
          onClick={stopPropagation}
          onKeyDown={stopPropagation}
          control={<Switch size="small" checked={useStrokeValue} onChange={toggle} />}
          label="Outline"
          labelPlacement="start"
          sx={{ m: 0, gap: 1 }}
        />
      }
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
          <UnitField id="width" value={width ?? 0} disabled={!useStrokeValue} min={0} onChange={changeWidth} />
          <FormControlLabel
            control={<Switch size="small" checked={stroke.scaleWithFont} onChange={toggleScale} />}
            label="Scale"
            title="Scale outline width with font size"
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant="body2">Line Cap</Typography>
          <RadioGroup row aria-label="Stroke line cap" value={lineCap} onChange={changeCap}>
            <FormControlLabel
              value="butt"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label="Butt"
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="round"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label="Round"
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="square"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label="Square"
              sx={RADIO_LABEL_SX}
            />
          </RadioGroup>
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <Typography variant="body2">Line Join</Typography>
          <RadioGroup row aria-label="Stroke line join" value={lineJoin} onChange={changeJoin}>
            <FormControlLabel
              value="miter"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label="Miter"
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="round"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label="Round"
              sx={RADIO_LABEL_SX}
            />
            <FormControlLabel
              value="bevel"
              control={<Radio size="small" color="default" sx={{ p: 0.5 }} />}
              label="Bevel"
              sx={RADIO_LABEL_SX}
            />
          </RadioGroup>
        </Box>
        <FormFill
          type={type}
          radioLabel="Fill Type"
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

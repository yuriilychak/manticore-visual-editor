import RadioGroupField from '@bitmap-font/components/radio-group-field';
import SwitchField from '@bitmap-font/components/switch-field';
import UnitField from '@bitmap-font/components/unit-field';
import FormFill from '@bitmap-font/forms/form-fill';
import { applyEffect } from '@bitmap-font/store/effect-drafts';
import { type FC, memo } from 'react';

import Box from '@mui/material/Box';

import type { EffectProps } from '../../effects';

import { RightBarSection } from '../right-bar-section';
import { useFillFields } from '../use-fill-fields';

const LINE_CAPS = { butt: 'butt', round: 'round', square: 'square' } as const;
const LINE_JOINS = { miter: 'miter', round: 'round', bevel: 'bevel' } as const;

const StrokeConfig: FC<EffectProps<'stroke'>> = ({ draft, dispatch }) => {
  const fields = useFillFields('stroke', dispatch);
  const handleApply = () => applyEffect(draft, dispatch);
  const { enabled: useStrokeValue, value: stroke } = draft;
  const toggle = () => dispatch({ type: 'enableEffect', key: 'stroke', enabled: !useStrokeValue });
  const changeStroke = <K extends 'width' | 'scaleWithFont' | 'lineCap' | 'lineJoin'>(
    value: (typeof stroke)[K],
    id: K
  ) => dispatch({ type: 'changeStroke', patch: { [id]: value } });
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
          <SwitchField
            compact
            id="scaleWithFont"
            labelKey="scale"
            titleKey="scaleStroke"
            value={stroke.scaleWithFont}
            onChange={changeStroke}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <RadioGroupField
            id="lineCap"
            ariaLabelKey="strokeLineCap"
            options={LINE_CAPS}
            value={lineCap}
            onChange={changeStroke}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <RadioGroupField
            id="lineJoin"
            ariaLabelKey="strokeLineJoin"
            options={LINE_JOINS}
            value={lineJoin}
            onChange={changeStroke}
          />
        </Box>
        <FormFill
          type={type}
          radioLabelKey="fillType"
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

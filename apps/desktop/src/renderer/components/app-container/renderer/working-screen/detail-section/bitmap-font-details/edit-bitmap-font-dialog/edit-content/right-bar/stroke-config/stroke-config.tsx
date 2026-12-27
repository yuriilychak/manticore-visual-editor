import RadioGroupField from '@bitmap-font/components/radio-group-field';
import SwitchField from '@bitmap-font/components/switch-field';
import UnitField from '@bitmap-font/components/unit-field';
import FormFill from '@bitmap-font/forms/form-fill';
import { type FC, memo } from 'react';

import Box from '@mui/material/Box';

import type { EffectConfigs } from '../../use-effect-configs';

import { RightBarSection } from '../right-bar-section';

const LINE_CAPS = { butt: 'butt', round: 'round', square: 'square' } as const;
const LINE_JOINS = { miter: 'miter', round: 'round', bevel: 'bevel' } as const;

const StrokeConfig: FC<EffectConfigs['stroke']> = ({ controls, value: stroke, fields, onChange }) => {
  const { width, lineJoin, lineCap, type, color, gradient, patternTexture } = stroke;

  return (
    <RightBarSection {...controls}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <UnitField id="width" value={width ?? 0} disabled={!controls.enabled} min={0} onChange={onChange} />
        <SwitchField
          labelPlacement="top"
          id="scaleWithFont"
          labelKey="scale"
          titleKey="scaleStroke"
          value={stroke.scaleWithFont}
          onChange={onChange}
        />
      </Box>

      <RadioGroupField
        id="lineCap"
        ariaLabelKey="strokeLineCap"
        options={LINE_CAPS}
        value={lineCap}
        onChange={onChange}
      />

      <RadioGroupField
        id="lineJoin"
        ariaLabelKey="strokeLineJoin"
        options={LINE_JOINS}
        value={lineJoin}
        onChange={onChange}
      />
      <FormFill
        type={type}
        radioLabelKey="fillType"
        radioGroupName="stroke-fill-type"
        color={color}
        gradient={gradient}
        patternTexture={patternTexture}
        {...fields}
      />
    </RightBarSection>
  );
};

export default memo(StrokeConfig);

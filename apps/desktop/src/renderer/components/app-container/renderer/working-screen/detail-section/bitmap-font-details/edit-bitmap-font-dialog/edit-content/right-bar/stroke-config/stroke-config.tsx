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
      <Box
        sx={
          controls.enabled
            ? {}
            : {
                opacity: 0.3,
                pointerEvents: 'none'
              }
        }
      >
        <Box sx={{ px: 2, my: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <UnitField id="width" value={width ?? 0} disabled={!controls.enabled} min={0} onChange={onChange} />
          <SwitchField
            compact
            id="scaleWithFont"
            labelKey="scale"
            titleKey="scaleStroke"
            value={stroke.scaleWithFont}
            onChange={onChange}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <RadioGroupField
            id="lineCap"
            ariaLabelKey="strokeLineCap"
            options={LINE_CAPS}
            value={lineCap}
            onChange={onChange}
          />
        </Box>

        <Box sx={{ px: 2, my: 4 }}>
          <RadioGroupField
            id="lineJoin"
            ariaLabelKey="strokeLineJoin"
            options={LINE_JOINS}
            value={lineJoin}
            onChange={onChange}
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

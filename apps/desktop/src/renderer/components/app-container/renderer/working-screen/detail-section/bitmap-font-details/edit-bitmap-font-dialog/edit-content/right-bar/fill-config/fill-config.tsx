import FormFill from '@bitmap-font/forms/form-fill';
import { type FC, memo } from 'react';

import type { EffectConfigs } from '../../use-effect-configs';

import { RightBarSection } from '../right-bar-section';
const FillConfig: FC<EffectConfigs['fill']> = ({ controls, value, fields }) => {
  const { type, color, gradient, patternTexture } = value;
  return (
    <RightBarSection {...controls}>
      <FormFill
        type={type}
        radioLabelKey="type"
        radioGroupName="fill-type"
        color={color}
        gradient={gradient}
        patternTexture={patternTexture}
        {...fields}
      />
    </RightBarSection>
  );
};

export default memo(FillConfig);

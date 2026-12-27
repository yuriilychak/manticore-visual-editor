import ColorInput from '@bitmap-font/components/color-input';
import SwitchField from '@bitmap-font/components/switch-field';
import UnitField from '@bitmap-font/components/unit-field';
import { type FC, memo } from 'react';

import Box from '@mui/material/Box';

import type { EffectConfigs } from '../../use-effect-configs';

import { RightBarSection } from '../right-bar-section';

const ShadowConfig: FC<EffectConfigs['shadow']> = ({ controls, value: shadow, onChange }) => {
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
          <UnitField id="offsetX" value={shadow?.offsetX ?? 0} disabled={!controls.enabled} onChange={onChange} />
          <UnitField id="offsetY" value={shadow?.offsetY ?? 0} disabled={!controls.enabled} onChange={onChange} />
          <UnitField id="blur" value={shadow?.blur ?? 0} disabled={!controls.enabled} min={0} onChange={onChange} />
          <ColorInput id="color" value={shadow.color} onChange={onChange} />
          <SwitchField
            compact
            id="scaleWithFont"
            labelKey="scale"
            titleKey={controls.section === 'shadow' ? 'scaleShadow' : 'scaleInnerShadow'}
            value={shadow.scaleWithFont}
            onChange={onChange}
          />
        </Box>
      </Box>
    </RightBarSection>
  );
};

export default memo(ShadowConfig);

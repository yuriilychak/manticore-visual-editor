import ConfigSection from '@bitmap-font/components/config-section';
import UnitField from '@bitmap-font/components/unit-field';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits';
import type { FontConfigProps } from '@bitmap-font/types';
import { type FC, memo } from 'react';

import Box from '@mui/material/Box';

import CompositField from './composit-field';
import VariationAxes from './variation-axes';

const FontConfig: FC<FontConfigProps> = ({ draft, font, onChange, onApply }) => {
  const { size, lineHeight, sizeRange, composit, variationSettings, dirty } = draft;

  return (
    <ConfigSection section="font" onApply={onApply} applyDisabled={!dirty}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px', px: 2, py: '8px' }}>
        <Box sx={{ display: 'flex', gap: '8px' }}>
          <UnitField id="fontSize" value={size} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={onChange} />
          <UnitField id="lineHeight" value={lineHeight} min={1} onChange={onChange} />
        </Box>
        <Box sx={{ display: 'flex', gap: '8px' }}>
          <UnitField id="minSize" value={sizeRange[0]} min={MIN_FONT_SIZE} max={size} onChange={onChange} />
          <UnitField id="maxSize" value={sizeRange[1]} min={size} max={MAX_FONT_SIZE} onChange={onChange} />
        </Box>
        {!!font?.variationAxes?.length && (
          <VariationAxes
            id="variationSettings"
            value={variationSettings}
            onChange={onChange}
            variationAxes={font.variationAxes}
            variationInstances={font.variationInstances}
          />
        )}
        <CompositField id="composit" value={composit} onChange={onChange} />
      </Box>
    </ConfigSection>
  );
};

export default memo(FontConfig);

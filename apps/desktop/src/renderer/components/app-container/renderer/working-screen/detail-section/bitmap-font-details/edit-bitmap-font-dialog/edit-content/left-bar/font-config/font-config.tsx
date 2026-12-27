import ConfigSection from '@bitmap-font/components/config-section';
import UnitField from '@bitmap-font/components/unit-field';
import { useFontResources } from '@bitmap-font/store';
import { applyFontDraft, setFontDraft, useFontDraft } from '@bitmap-font/store/font-draft-store';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@bitmap-font/store/font-size-limits';
import type { FC } from 'react';

import Box from '@mui/material/Box';

import CompositField from './composit-field';
import VariationAxes from './variation-axes';

type FontFieldChange =
  | [value: number, id: 'fontSize' | 'lineHeight' | 'minSize' | 'maxSize']
  | [value: boolean, id: 'composit']
  | [value: Record<string, number>, id: 'variationSettings'];

const FontConfig: FC = () => {
  const [font] = useFontResources();
  const { size, lineHeight, sizeRange, composit, variationSettings, dirty } = useFontDraft();

  const handleUnitChange = (...[value, id]: FontFieldChange) => {
    switch (id) {
      case 'variationSettings':
        setFontDraft({ variationSettings: value });
        break;
      case 'composit':
        setFontDraft({ composit: value });
        break;
      case 'fontSize':
        setFontDraft({ size: value, sizeRange: [value, value] });
        break;
      case 'lineHeight':
        setFontDraft({ lineHeight: value });
        break;
      case 'minSize':
        setFontDraft({ sizeRange: [value, sizeRange[1]] });
        break;
      case 'maxSize':
        setFontDraft({ sizeRange: [sizeRange[0], value] });
        break;
    }
  };

  return (
    <ConfigSection title="Font" onApply={applyFontDraft} applyDisabled={!dirty}>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField id="fontSize" value={size} min={MIN_FONT_SIZE} max={MAX_FONT_SIZE} onChange={handleUnitChange} />
        <UnitField id="lineHeight" value={lineHeight} min={1} onChange={handleUnitChange} />
      </Box>
      <Box sx={{ px: 2, my: 4, display: 'flex', gap: 1 }}>
        <UnitField id="minSize" value={sizeRange[0]} min={MIN_FONT_SIZE} max={size} onChange={handleUnitChange} />
        <UnitField id="maxSize" value={sizeRange[1]} min={size} max={MAX_FONT_SIZE} onChange={handleUnitChange} />
      </Box>
      {!!font?.variationAxes?.length && (
        <VariationAxes
          id="variationSettings"
          value={variationSettings}
          onChange={handleUnitChange}
          variationAxes={font.variationAxes}
          variationInstances={font.variationInstances}
        />
      )}
      <CompositField id="composit" value={composit} onChange={handleUnitChange} />
    </ConfigSection>
  );
};

export default FontConfig;

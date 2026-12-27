import ColorInput from '@bitmap-font/components/color-input';
import UnitField from '@bitmap-font/components/unit-field';
import { applyEffect } from '@bitmap-font/store/effect-drafts';
import { type FC, memo, type SyntheticEvent } from 'react';

import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';

import type { EffectProps } from '../effects';

import RightBarSection from './right-bar-section';

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();
const ShadowConfig: FC<EffectProps<'shadow' | 'innerShadow'>> = ({ draft, dispatch }) => {
  const effect = draft.key;
  const handleApply = () => applyEffect(draft, dispatch);
  const { enabled: shadowEnabled, value: shadow } = draft;
  const label = effect === 'shadow' ? 'Shadow' : 'Inner Shadow';
  const toggle = () => dispatch({ type: 'enableEffect', key: effect, enabled: !shadowEnabled });
  const changeNumber = (value: number, id: 'offsetX' | 'offsetY' | 'blur') =>
    dispatch({ type: 'changeShadow', key: effect, patch: { [id]: value } });
  const changeColor = (color: string) => dispatch({ type: 'changeShadow', key: effect, patch: { color } });
  const toggleScale = () =>
    dispatch({ type: 'changeShadow', key: effect, patch: { scaleWithFont: !shadow.scaleWithFont } });
  return (
    <RightBarSection
      enabled={shadowEnabled}
      onApply={handleApply}
      applyDisabled={!draft.dirty}
      applyLabel={label}
      title={
        <FormControlLabel
          onClick={stopPropagation}
          onKeyDown={stopPropagation}
          control={<Switch size="small" checked={shadowEnabled} onChange={toggle} />}
          label={label}
          labelPlacement="start"
          sx={{ m: 0, gap: 1 }}
        />
      }
    >
      <Box
        sx={
          shadowEnabled
            ? {}
            : {
                opacity: 0.3,
                pointerEvents: 'none'
              }
        }
      >
        <Box sx={{ px: 2, my: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <UnitField id="offsetX" value={shadow?.offsetX ?? 0} disabled={!shadowEnabled} onChange={changeNumber} />
          <UnitField id="offsetY" value={shadow?.offsetY ?? 0} disabled={!shadowEnabled} onChange={changeNumber} />
          <UnitField id="blur" value={shadow?.blur ?? 0} disabled={!shadowEnabled} min={0} onChange={changeNumber} />
          <Tooltip title="Color">
            <Box sx={{ flex: '0 0 auto', display: 'flex' }}>
              <ColorInput color={shadow?.color || ''} onChange={changeColor} />
            </Box>
          </Tooltip>
          <FormControlLabel
            control={<Switch size="small" checked={shadow.scaleWithFont} onChange={toggleScale} />}
            label="Scale"
            title={
              effect === 'shadow'
                ? 'Scale shadow blur and offsets with font size'
                : 'Scale inner shadow blur and offsets with font size'
            }
            sx={{ m: 0, flex: '0 0 auto', '& .MuiFormControlLabel-label': { fontSize: '0.75rem' } }}
          />
        </Box>
      </Box>
    </RightBarSection>
  );
};

export default memo(ShadowConfig);

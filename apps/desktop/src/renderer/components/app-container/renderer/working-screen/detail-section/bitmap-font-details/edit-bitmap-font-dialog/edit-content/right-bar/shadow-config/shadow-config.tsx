import ColorInput from '@bitmap-font/components/color-input';
import SwitchField from '@bitmap-font/components/switch-field';
import UnitField from '@bitmap-font/components/unit-field';
import { applyEffect } from '@bitmap-font/store/effect-drafts';
import { type FC, memo } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';

import type { EffectProps } from '../../effects';

import { RightBarSection } from '../right-bar-section';

const ShadowConfig: FC<EffectProps<'shadow' | 'innerShadow'>> = ({ draft, dispatch }) => {
  const { t } = useTranslation();
  const effect = draft.key;
  const handleApply = () => applyEffect(draft, dispatch);
  const { enabled: shadowEnabled, value: shadow } = draft;
  const toggle = () => dispatch({ type: 'enableEffect', key: effect, enabled: !shadowEnabled });
  const changeShadow = <K extends 'offsetX' | 'offsetY' | 'blur' | 'scaleWithFont'>(value: (typeof shadow)[K], id: K) =>
    dispatch({ type: 'changeShadow', key: effect, patch: { [id]: value } });
  const changeColor = (color: string) => dispatch({ type: 'changeShadow', key: effect, patch: { color } });
  return (
    <RightBarSection
      enabled={shadowEnabled}
      onApply={handleApply}
      applyDisabled={!draft.dirty}
      section={draft.key}
      onToggle={toggle}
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
          <UnitField id="offsetX" value={shadow?.offsetX ?? 0} disabled={!shadowEnabled} onChange={changeShadow} />
          <UnitField id="offsetY" value={shadow?.offsetY ?? 0} disabled={!shadowEnabled} onChange={changeShadow} />
          <UnitField id="blur" value={shadow?.blur ?? 0} disabled={!shadowEnabled} min={0} onChange={changeShadow} />
          <Tooltip title={t('bitmapFont.color')}>
            <Box sx={{ flex: '0 0 auto', display: 'flex' }}>
              <ColorInput color={shadow?.color || ''} onChange={changeColor} />
            </Box>
          </Tooltip>
          <SwitchField
            compact
            id="scaleWithFont"
            labelKey="scale"
            titleKey={effect === 'shadow' ? 'scaleShadow' : 'scaleInnerShadow'}
            value={shadow.scaleWithFont}
            onChange={changeShadow}
          />
        </Box>
      </Box>
    </RightBarSection>
  );
};

export default memo(ShadowConfig);

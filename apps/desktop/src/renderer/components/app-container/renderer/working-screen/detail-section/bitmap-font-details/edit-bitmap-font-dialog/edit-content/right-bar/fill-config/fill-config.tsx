import FormFill from '@bitmap-font/forms/form-fill';
import { applyEffect } from '@bitmap-font/store/effect-drafts';
import { type FC, memo } from 'react';
import { useTranslation } from 'react-i18next';

import type { EffectProps } from '../../effects';

import { RightBarSection } from '../right-bar-section';
import { useFillFields } from '../use-fill-fields';
const FillConfig: FC<EffectProps<'fill'>> = ({ draft, dispatch }) => {
  const { t } = useTranslation();
  const fields = useFillFields('fill', dispatch);
  const handleApply = () => applyEffect(draft, dispatch);
  const { type, color, gradient, patternTexture } = draft.value;
  return (
    <RightBarSection section={draft.key} onApply={handleApply} applyDisabled={!draft.dirty}>
      <FormFill
        type={type}
        radioLabel={t('bitmapFont.type')}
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

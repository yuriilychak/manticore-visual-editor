import FormFill from '@bitmap-font/forms/form-fill'
import { applyEffectDraft, fillDraftActions, useEffectDirty, useEffectDraft } from '@bitmap-font/store/effect-draft-store'
import { FunctionComponent } from 'react'

import RightBarSection from './right-bar-section'

const FillConfig: FunctionComponent = () => {
  const { type, color, gradient, patternTexture } = useEffectDraft('fill')
  const dirty = useEffectDirty('fill')

  return (
    <RightBarSection title='Fill' onApply={() => applyEffectDraft('fill')} applyDisabled={!dirty}>
      <FormFill
        type={type}
        radioLabel='Type'
        radioGroupName='fill-type'
        color={color}
        gradient={gradient}
        patternTexture={patternTexture}
        onTypeChange={fillDraftActions.setType}
        onColorChange={fillDraftActions.setColor}
        onGradientTypeChange={fillDraftActions.setGradientType}
        onGradientAngleChange={fillDraftActions.setGradientAngle}
        onGradientColorAdd={fillDraftActions.addGradientColor}
        onGradientPaletteUpdate={fillDraftActions.updateGradientPalette}
        onPatternImageChange={fillDraftActions.setPatternImage}
        onPatternRepetitionChange={fillDraftActions.setPatternRepetition}
        onPatternScaleChange={fillDraftActions.setPatternScale}
      />
    </RightBarSection>
  )
}

export default FillConfig

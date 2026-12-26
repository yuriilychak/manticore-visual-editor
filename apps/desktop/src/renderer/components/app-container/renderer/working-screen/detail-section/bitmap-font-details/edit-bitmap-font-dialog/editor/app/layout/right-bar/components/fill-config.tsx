import { FunctionComponent } from 'react'
import FormFill from 'src/app/layout/common/form-fill'
import { applyEffectDraft, fillDraftActions, useEffectDirty, useEffectDraft } from 'src/store/legend/stores/effect-draft-store'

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

import ConfigSection from '@bitmap-font/components/config-section'
import FormAdjustMetric from '@bitmap-font/forms/form-adjust-metric'
import {
  setGlobalXAdvance,
  setGlobalXOffset,
  setGlobalYOffset,
  useGlobalAdjustMetric,
} from '@bitmap-font/store'
import { FunctionComponent } from 'react'

const GlobalMetric: FunctionComponent = () => {
  const globalAdjustMetric = useGlobalAdjustMetric()

  return (
    <ConfigSection title='Global Metric Adjustments'>
      <FormAdjustMetric
        xAdvance={globalAdjustMetric.xAdvance}
        xOffset={globalAdjustMetric.xOffset}
        yOffset={globalAdjustMetric.yOffset}
        setXAdvance={setGlobalXAdvance}
        setXOffset={setGlobalXOffset}
        setYOffset={setGlobalYOffset}
      />
    </ConfigSection>
  )
}

export default GlobalMetric

import ConfigSection from '@bitmap-font/components/config-section';
import FormAdjustMetric from '@bitmap-font/forms/form-adjust-metric';
import { setGlobalAdjustMetric, useGlobalAdjustMetric } from '@bitmap-font/store';
import { FunctionComponent } from 'react';

const GlobalMetric: FunctionComponent = () => {
  const globalAdjustMetric = useGlobalAdjustMetric();

  return (
    <ConfigSection title="Global Metric Adjustments">
      <FormAdjustMetric value={globalAdjustMetric} onChange={setGlobalAdjustMetric} />
    </ConfigSection>
  );
};

export default GlobalMetric;

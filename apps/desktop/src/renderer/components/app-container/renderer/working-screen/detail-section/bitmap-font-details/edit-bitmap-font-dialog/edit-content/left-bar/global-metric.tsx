import ConfigSection from '@bitmap-font/components/config-section';
import FormAdjustMetric from '@bitmap-font/forms/form-adjust-metric';
import { memo, type ComponentProps, type FC } from 'react';

const GlobalMetric: FC<ComponentProps<typeof FormAdjustMetric>> = (props) => (
  <ConfigSection title="Global Metric Adjustments">
    <FormAdjustMetric {...props} />
  </ConfigSection>
);

export default memo(GlobalMetric);

import ConfigSection from '@bitmap-font/components/config-section';
import FormAdjustMetric from '@bitmap-font/forms/form-adjust-metric';
import { type ComponentProps, type FC, memo } from 'react';

import Box from '@mui/material/Box';

const GlobalMetric: FC<ComponentProps<typeof FormAdjustMetric>> = (props) => (
  <ConfigSection section="globalMetric">
    <Box sx={{ px: 2, py: '8px' }}>
      <FormAdjustMetric {...props} />
    </Box>
  </ConfigSection>
);

export default memo(GlobalMetric);

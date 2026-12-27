import UnitField from '@bitmap-font/components/unit-field';
import type { MetricData } from '@snowb/font-engine';
import type { FC } from 'react';

import Box from '@mui/material/Box';

interface FormAdjustMetricProps {
  value: MetricData;
  onChange: (value: number, id: keyof MetricData) => void;
}

const FormAdjustMetric: FC<FormAdjustMetricProps> = ({ value, onChange }) => (
  <Box sx={{ display: 'flex', gap: '8px' }}>
    <UnitField id="xAdvance" value={value.xAdvance} onChange={onChange} />
    <UnitField id="xOffset" value={value.xOffset} onChange={onChange} />
    <UnitField id="yOffset" value={value.yOffset} onChange={onChange} />
  </Box>
);

export default FormAdjustMetric;

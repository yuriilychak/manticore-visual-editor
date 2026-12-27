import { Sidebar } from '@bitmap-font/components/sidebar';
import type { SectionProps } from '@bitmap-font/types';
import type { FC } from 'react';

import { FontConfig } from './font-config';
import GlobalMetric from './global-metric';
import Glyphs from './glyphs';

const LeftBar: FC<SectionProps> = ({ phase }) => {
  return (
    <Sidebar phase={phase} title="Font Config" width="256px" sections={['Font', 'Glyphs', 'Global Metric Adjustments']}>
      <FontConfig />
      <Glyphs />
      <GlobalMetric />
    </Sidebar>
  );
};

export default LeftBar;

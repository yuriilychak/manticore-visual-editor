import type { FC } from 'react';
import { Sidebar } from 'src/app/components/sidebar';
import type { SectionProps } from 'src/app/layout/types';

import FontConfig from './components/font-config';
import GlobalMetric from './components/global-metric';
import Glyphs from './components/glyphs';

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

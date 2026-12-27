import { Sidebar } from '@bitmap-font/components/sidebar';
import type { FontConfigProps, GlyphsProps, SectionProps } from '@bitmap-font/types';
import { type ComponentProps, type FC, memo } from 'react';

import { FontConfig } from './font-config';
import GlobalMetric from './global-metric';
import Glyphs from './glyphs';

type Props = SectionProps & {
  fontConfig: FontConfigProps | null;
  globalMetric: ComponentProps<typeof GlobalMetric>;
  glyphs: GlyphsProps;
};

const LeftBar: FC<Props> = ({ fontConfig, globalMetric, glyphs, phase }) => {
  return (
    <Sidebar phase={phase} title="Font Config" width="256px" sections={['Font', 'Glyphs', 'Global Metric Adjustments']}>
      {fontConfig && <FontConfig {...fontConfig} />}
      <Glyphs {...glyphs} />
      <GlobalMetric {...globalMetric} />
    </Sidebar>
  );
};

export default memo(LeftBar);

import type { FC } from 'react';
import { Sidebar } from 'src/app/components/sidebar';
import FillConfig from 'src/app/layout/right-bar/components/fill-config';
import ImageGlyphConfig from 'src/app/layout/right-bar/components/image-glyph-config';
import InnerShadowConfig from 'src/app/layout/right-bar/components/inner-shadow-config';
import ShadowConfig from 'src/app/layout/right-bar/components/shadow-config';
import StrokeConfig from 'src/app/layout/right-bar/components/stroke-config';
import type { SectionProps } from 'src/app/layout/types';

import Box from '@mui/material/Box';

const RightBar: FC<SectionProps> = ({ phase }) => {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '300px', minHeight: 0, gap: '4px' }}>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar
          phase={phase}
          title="Style Config"
          width="100%"
          sections={['Fill', 'Outline', 'Shadow', 'Inner Shadow']}
        >
          <FillConfig />
          <StrokeConfig />
          <ShadowConfig />
          <InnerShadowConfig />
        </Sidebar>
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar phase={phase} title="Image Glyphs" width="100%">
          <ImageGlyphConfig />
        </Sidebar>
      </Box>
    </Box>
  );
};

export default RightBar;

import { Sidebar } from '@bitmap-font/components/sidebar';
import type { SectionProps } from '@bitmap-font/types';
import { type Dispatch, type FC, memo } from 'react';

import Box from '@mui/material/Box';

import type { ImageAction, ImageListProps } from '../glyph-drafts';
import type { EffectConfigs } from '../use-effect-configs';

import { FillConfig } from './fill-config';
import { ImageGlyphConfig } from './image-glyph-config';
import { ShadowConfig } from './shadow-config';
import { StrokeConfig } from './stroke-config';

type Props = SectionProps & {
  effectConfigs: EffectConfigs | null;
  imageDrafts: ImageListProps['drafts'];
  dispatch: Dispatch<ImageAction>;
};
const RightBar: FC<Props> = ({ phase, effectConfigs, imageDrafts, dispatch }) => {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '300px', minHeight: 0, gap: '8px' }}>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar phase={phase} sidebar="styleConfig" width="100%">
          {effectConfigs && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <FillConfig {...effectConfigs.fill} />
              <StrokeConfig {...effectConfigs.stroke} />
              <ShadowConfig {...effectConfigs.shadow} />
              <ShadowConfig {...effectConfigs.innerShadow} />
            </Box>
          )}
        </Sidebar>
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar phase={phase} sidebar="imageGlyphs" width="100%">
          <ImageGlyphConfig drafts={imageDrafts} dispatch={dispatch} />
        </Sidebar>
      </Box>
    </Box>
  );
};

export default memo(RightBar);

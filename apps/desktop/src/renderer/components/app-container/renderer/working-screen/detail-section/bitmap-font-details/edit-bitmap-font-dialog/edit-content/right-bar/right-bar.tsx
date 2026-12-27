import { Sidebar } from '@bitmap-font/components/sidebar';
import type { SectionProps } from '@bitmap-font/types';
import { type Dispatch, type FC, memo } from 'react';

import Box from '@mui/material/Box';

import type { EffectAction, Effects } from '../effects';
import type { ImageAction, ImageListProps } from '../glyph-drafts';

import { FillConfig } from './fill-config';
import { ImageGlyphConfig } from './image-glyph-config';
import { ShadowConfig } from './shadow-config';
import { StrokeConfig } from './stroke-config';

type Props = SectionProps & {
  effects: Effects | null;
  imageDrafts: ImageListProps['drafts'];
  dispatch: Dispatch<EffectAction | ImageAction>;
};
const RightBar: FC<Props> = ({ phase, effects, imageDrafts, dispatch }) => {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '300px', minHeight: 0, gap: '4px' }}>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar phase={phase} sidebar="styleConfig" width="100%">
          {effects && (
            <>
              <FillConfig draft={effects.fill} dispatch={dispatch} />
              <StrokeConfig draft={effects.stroke} dispatch={dispatch} />
              <ShadowConfig draft={effects.shadow} dispatch={dispatch} />
              <ShadowConfig draft={effects.innerShadow} dispatch={dispatch} />
            </>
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

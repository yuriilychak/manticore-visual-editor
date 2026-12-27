import { Sidebar } from '@bitmap-font/components/sidebar';
import FillConfig from '@bitmap-font/right-bar/fill-config';
import ImageGlyphConfig from '@bitmap-font/right-bar/image-glyph-config';
import ShadowConfig from '@bitmap-font/right-bar/shadow-config';
import StrokeConfig from '@bitmap-font/right-bar/stroke-config';
import type { SectionProps } from '@bitmap-font/types';
import { memo, type Dispatch, type FC } from 'react';

import Box from '@mui/material/Box';

import type { Effects, EffectAction } from '../effects';
import type { ImageAction, ImageListProps } from '../glyph-drafts';

type Props = SectionProps & {
  effects: Effects | null;
  imageDrafts: ImageListProps['drafts'];
  dispatch: Dispatch<EffectAction | ImageAction>;
};
const RightBar: FC<Props> = ({ phase, effects, imageDrafts, dispatch }) => {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', width: '300px', minHeight: 0, gap: '4px' }}>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Sidebar
          phase={phase}
          title="Style Config"
          width="100%"
          sections={['Fill', 'Outline', 'Shadow', 'Inner Shadow']}
        >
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
        <Sidebar phase={phase} title="Image Glyphs" width="100%">
          <ImageGlyphConfig drafts={imageDrafts} dispatch={dispatch} />
        </Sidebar>
      </Box>
    </Box>
  );
};

export default memo(RightBar);

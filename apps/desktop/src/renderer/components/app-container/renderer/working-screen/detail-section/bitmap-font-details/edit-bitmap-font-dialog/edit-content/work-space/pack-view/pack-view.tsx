import { type FC, memo } from 'react';

import Box from '@mui/material/Box';

import ControllerBar from '../controller-bar';
import type { CombinedFontPreview } from '../main-view/use-combined-font-preview';
import type { AtlasControls } from '../reducer';

import PackCanvas from './pack-canvas';

const PackView: FC<AtlasControls & { font: CombinedFontPreview | null; atlasIndex: number; atlasName: string }> = ({
  font,
  atlasIndex,
  atlasName,
  ...controls
}) => {
  const atlas = font?.atlases[atlasIndex] ?? null;
  return (
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
      <PackCanvas {...controls} atlas={atlas} atlasName={atlasName} />
      <ControllerBar
        dispatch={controls.dispatch}
        scale={controls.transform.scale}
        isDarkBg={controls.isDarkBg}
        atlas={atlas}
      />
    </Box>
  );
};

export default memo(PackView);

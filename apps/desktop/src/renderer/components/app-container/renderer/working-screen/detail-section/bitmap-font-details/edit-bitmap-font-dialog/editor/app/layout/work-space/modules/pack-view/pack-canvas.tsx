import { type FC, useEffect, useRef } from 'react';
import { DARK_CHECKERBOARD, LIGHT_CHECKERBOARD } from 'src/app/checkerboard';
import { useIsPacking, useIsRenderingGlyphs, usePackFailed } from 'src/store/legend';
import { isAtlasRegenerating } from 'src/store/legend/actions/packing-actions';
import { MAX_ATLAS_SIZE } from 'src/store/legend/atlas-limits';
import type { CanvasSource } from 'src/store/legend/types';

import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';

import { useCanvasControls, useWorkspace } from '../../use-workspace';

const PackCanvas: FC<{ atlas: CanvasSource | null; atlasName: string }> = ({ atlas, atlasName }) => {
  const [
    {
      isDarkBg,
      atlas: { scale, offsetX, offsetY }
    }
  ] = useWorkspace();
  const isPacking = useIsPacking();
  const isRenderingGlyphs = useIsRenderingGlyphs();
  const atlasIsPacking = isPacking && isAtlasRegenerating(atlasName);
  const atlasIsRendering = isRenderingGlyphs && isAtlasRegenerating(atlasName);
  const packFailed = usePackFailed();
  const packWidth = atlas?.width ?? 0;
  const packHeight = atlas?.height ?? 0;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const domRef = useRef<HTMLDivElement>(null);
  const [isDragging, handleMouseDown] = useCanvasControls('atlas', domRef);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !atlas || atlasIsPacking || packFailed || !packWidth || !packHeight) return;
    canvas.width = packWidth;
    canvas.height = packHeight;
    canvas.getContext('2d')?.drawImage(atlas, 0, 0);
  }, [atlas, atlasIsPacking, packFailed, packWidth, packHeight]);

  return (
    <Box
      ref={domRef}
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        flex: 1,
        minHeight: 0
      }}
      style={{
        cursor: isDragging ? 'grabbing' : 'grab',
        userSelect: 'none'
      }}
      onMouseDown={handleMouseDown}
    >
      {!packFailed && packWidth <= MAX_ATLAS_SIZE && (
        <Box
          aria-hidden
          component="canvas"
          ref={canvasRef}
          sx={{
            imageRendering: 'pixelated',
            ...(isDarkBg ? DARK_CHECKERBOARD : LIGHT_CHECKERBOARD),
            position: 'absolute',
            left: '50%',
            top: '50%'
          }}
          style={{
            width: packWidth,
            height: packHeight,
            marginLeft: packWidth / -2,
            marginTop: packHeight / -2,
            transform: `scale(${scale}) translate(${offsetX}px,${offsetY}px)`
          }}
        />
      )}
      {(atlasIsPacking || atlasIsRendering) && (
        <Box
          aria-label="Regenerating atlas"
          role="status"
          sx={{
            position: 'absolute',
            inset: 0,
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            color: '#fff'
          }}
        >
          <CircularProgress color="inherit" size={40} />
        </Box>
      )}
    </Box>
  );
};

export default PackCanvas;

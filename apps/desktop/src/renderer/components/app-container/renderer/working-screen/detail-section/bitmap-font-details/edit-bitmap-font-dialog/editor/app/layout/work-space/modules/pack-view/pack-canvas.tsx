import { type FC, useLayoutEffect, useRef } from 'react';
import { useIsPacking, useIsRenderingGlyphs, usePackFailed } from 'src/store/legend';
import { isAtlasRegenerating } from 'src/store/legend/actions/packing-actions';
import type { CanvasSource } from 'src/store/legend/types';

import { CanvasSpinner } from '../../canvas-spinner';
import { useCanvasControls, useWorkspace } from '../../use-workspace';

import { createAtlasRenderer } from './atlas-renderer';

const PackCanvas: FC<{ atlas: CanvasSource | null; atlasName: string }> = ({ atlas, atlasName }) => {
  const [{ isDarkBg, atlas: transform }] = useWorkspace();
  const isPacking = useIsPacking();
  const isRenderingGlyphs = useIsRenderingGlyphs();
  const isBusy = (isPacking || isRenderingGlyphs) && isAtlasRegenerating(atlasName);
  const packFailed = usePackFailed();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createAtlasRenderer> | null>(null);
  const [isDragging, handleMouseDown] = useCanvasControls('atlas', canvasRef);

  useLayoutEffect(() => {
    const instance = createAtlasRenderer(canvasRef.current!);
    renderer.current = instance;
    return () => {
      instance.dispose();
      renderer.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    // Packing can refresh the pixels of an existing atlas in place.
    if (!isBusy || packFailed || !atlas)
      renderer.current?.update(packFailed ? null : atlas, { atlas: transform, isDarkBg });
  }, [atlas, transform, isDarkBg, isBusy, packFailed]);

  return (
    <>
      <canvas
        aria-label="Bitmap font atlas"
        ref={canvasRef}
        style={{
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          cursor: isDragging ? 'grabbing' : 'grab',
          userSelect: 'none'
        }}
        onMouseDown={handleMouseDown}
      />
      {isBusy && <CanvasSpinner canvas="atlas" color="#fff" />}
    </>
  );
};

export default PackCanvas;

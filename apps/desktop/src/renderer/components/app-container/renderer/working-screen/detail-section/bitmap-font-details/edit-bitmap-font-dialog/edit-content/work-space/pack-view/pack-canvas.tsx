import { useIsPacking, useIsRenderingGlyphs, usePackFailed } from '@bitmap-font/store';
import { isAtlasRegenerating } from '@bitmap-font/store/actions/packing-actions';
import type { CanvasSource } from '@bitmap-font/store/types';
import { type FC, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import CanvasSpinner from '../canvas-spinner';
import type { AtlasControls } from '../reducer';
import { useCanvasControls } from '../use-canvas-controls';

import { createAtlasRenderer } from './atlas-renderer';

const PackCanvas: FC<AtlasControls & { atlas: CanvasSource | null; atlasName: string }> = ({
  atlas,
  atlasName,
  isDarkBg,
  transform,
  dispatch
}) => {
  const { t } = useTranslation();
  const isPacking = useIsPacking();
  const isRenderingGlyphs = useIsRenderingGlyphs();
  const isBusy = (isPacking || isRenderingGlyphs) && isAtlasRegenerating(atlasName);
  const packFailed = usePackFailed();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createAtlasRenderer> | null>(null);
  const [isDragging, handleMouseDown] = useCanvasControls('atlas', canvasRef, dispatch);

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
        aria-label={t('bitmapFont.atlasCanvas')}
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
      <CanvasSpinner loading={isBusy} canvas="atlas" color="#fff" />
    </>
  );
};

export default PackCanvas;

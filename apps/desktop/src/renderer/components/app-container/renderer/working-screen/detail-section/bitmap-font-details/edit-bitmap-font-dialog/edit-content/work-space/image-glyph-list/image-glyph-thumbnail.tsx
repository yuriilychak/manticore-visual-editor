import { CheckerboardBuilder } from '@bitmap-font/checkerboard-builder';
import type { CanvasSource } from '@bitmap-font/store/types';
import { type FC, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

const SIZE = 64;

const ImageGlyphThumbnail: FC<{ source: CanvasSource | null; fileName?: string }> = ({ source, fileName }) => {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    const context = canvas.getContext('2d')!;
    const pixels = Math.round(SIZE * window.devicePixelRatio);
    canvas.width = canvas.height = pixels;
    context.scale(pixels / SIZE, pixels / SIZE);
    context.fillStyle = CheckerboardBuilder.dark.build(context);
    context.fillRect(0, 0, SIZE, SIZE);

    if (!source?.width || !source.height) return;
    const scale = SIZE / Math.max(source.width, source.height);
    const width = source.width * scale;
    const height = source.height * scale;
    context.drawImage(source, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
  }, [source]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={fileName || t('bitmapFont.image')}
      style={{ width: SIZE, height: SIZE, flexShrink: 0 }}
    />
  );
};

export default ImageGlyphThumbnail;

import { CheckerboardBuilder } from '@bitmap-font/checkerboard-builder';
import { type FC, useLayoutEffect, useRef } from 'react';

const PreviewCheckerboard: FC<{ isDarkBg: boolean }> = ({ isDarkBg }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    const context = canvas.getContext('2d')!;
    const builder = isDarkBg ? CheckerboardBuilder.dark : CheckerboardBuilder.light;
    const pattern = builder.build(context);
    // One canvas pixel per CSS pixel keeps the tiles independent of text zoom.
    const observer = new ResizeObserver(([{ contentRect }]) => {
      canvas.width = Math.round(contentRect.width);
      canvas.height = Math.round(contentRect.height);
      context.fillStyle = pattern;
      context.fillRect(0, 0, canvas.width, canvas.height);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [isDarkBg]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: -1, pointerEvents: 'none' }}
    />
  );
};

export default PreviewCheckerboard;

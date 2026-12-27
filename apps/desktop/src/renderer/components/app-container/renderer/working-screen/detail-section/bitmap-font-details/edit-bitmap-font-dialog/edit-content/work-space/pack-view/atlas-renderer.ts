import { MAX_ATLAS_SIZE } from '@bitmap-font/store/atlas-limits';
import type { CanvasSource } from '@bitmap-font/store/types';

import type { INITIAL_WORKSPACE } from '../reducer';

type View = Pick<typeof INITIAL_WORKSPACE, 'atlas' | 'isDarkBg'>;

function checkerboard(context: CanvasRenderingContext2D, base: string, square: string) {
  const tile = new OffscreenCanvas(20, 20);
  const paint = tile.getContext('2d')!;
  paint.fillStyle = base;
  paint.fillRect(0, 0, 20, 20);
  paint.fillStyle = square;
  paint.fillRect(0, 0, 10, 10);
  paint.fillRect(10, 10, 10, 10);
  return context.createPattern(tile, 'repeat') ?? base;
}

export function createAtlasRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')!;
  const light = checkerboard(context, '#ffffff', '#e0e0e0');
  const dark = checkerboard(context, '#2a2a2a', '#505050');
  let frame: number | undefined;
  let source: CanvasSource | null = null;
  let view: View | undefined;

  function draw() {
    frame = undefined;
    const { width, height } = canvas;
    context.resetTransform();
    context.clearRect(0, 0, width, height);
    if (
      !source ||
      !view ||
      !width ||
      !height ||
      !source.width ||
      !source.height ||
      source.width > MAX_ATLAS_SIZE ||
      source.height > MAX_ATLAS_SIZE
    )
      return;

    const { scale, offsetX, offsetY } = view.atlas;
    const zoom = scale * window.devicePixelRatio;
    const x = width / 2 + (offsetX - source.width / 2) * zoom;
    const y = height / 2 + (offsetY - source.height / 2) * zoom;

    // Keep whole edge pixels and let the viewport clip their fractional coverage.
    const left = Math.max(0, Math.floor(-x / zoom));
    const top = Math.max(0, Math.floor(-y / zoom));
    const w = Math.min(source.width, Math.ceil((width - x) / zoom)) - left;
    const h = Math.min(source.height, Math.ceil((height - y) / zoom)) - top;
    if (w <= 0 || h <= 0) return;

    context.setTransform(zoom, 0, 0, zoom, x, y);
    context.imageSmoothingEnabled = false;
    context.fillStyle = view.isDarkBg ? dark : light;
    context.fillRect(left, top, w, h);
    context.drawImage(source, left, top, w, h, left, top, w, h);
  }

  const observer = new ResizeObserver(([entry]) => {
    const size = entry.devicePixelContentBoxSize[0];
    canvas.width = size.inlineSize;
    canvas.height = size.blockSize;
    if (frame !== undefined) cancelAnimationFrame(frame);
    draw();
  });
  observer.observe(canvas, { box: 'device-pixel-content-box' });

  return {
    update(atlas: CanvasSource | null, next: View) {
      source = atlas;
      view = next;
      frame ??= requestAnimationFrame(draw);
    },
    dispose() {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    }
  };
}

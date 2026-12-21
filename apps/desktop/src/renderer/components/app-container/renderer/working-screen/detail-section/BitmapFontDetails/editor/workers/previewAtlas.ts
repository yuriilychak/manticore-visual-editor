import { type PackableRectangle, packAuto } from 'maxrects-packer/rectangles';

export interface PreviewRectangle extends PackableRectangle {
  letter: string;
}

export interface GlyphDraw {
  source: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
}

export interface PreviewRequest {
  rectangles: PreviewRectangle[];
  sources: ImageBitmap[];
  draws: Array<GlyphDraw | null>;
  padding: number;
}

export async function packAndRenderPreview({ rectangles, sources, draws, padding }: PreviewRequest): Promise<{
  rectangles: PreviewRectangle[];
  canvas: OffscreenCanvas;
}> {
  const indexed = rectangles.map((rectangle, inputIndex) => ({ ...rectangle, inputIndex }));
  const packed = await packAuto(indexed);
  const extent = packed.reduce(
    (size, rectangle) => Math.max(size, rectangle.x + rectangle.width, rectangle.y + rectangle.height),
    1
  );
  const side = 2 ** Math.ceil(Math.log2(extent));
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Cannot create atlas canvas');
  for (const rectangle of packed) {
    const draw = draws[rectangle.inputIndex];
    if (draw)
      context.drawImage(
        sources[draw.source],
        draw.sx,
        draw.sy,
        draw.sw,
        draw.sh,
        rectangle.x + padding,
        rectangle.y + padding,
        draw.dw,
        draw.dh
      );
  }
  return { rectangles: packed.map(({ inputIndex, x, y }) => ({ ...rectangles[inputIndex], x, y })), canvas };
}

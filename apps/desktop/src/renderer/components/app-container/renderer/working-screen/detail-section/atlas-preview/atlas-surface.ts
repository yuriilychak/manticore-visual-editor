import type { ProjectImagePolygonSettings } from '@manticore/project/image-polygon-settings';
import type { AtlasSprite } from 'atlas-output-pipeline';
import type { AtlasLayout } from 'atlas-packer';

type Placement = AtlasLayout['items'][number];
type PolygonBounds = { height: number; maxX: number; maxY: number; minX: number; minY: number; width: number };

export type AtlasDraw = {
  bitmap: ImageBitmap;
  placements: readonly Placement[];
  settings: ProjectImagePolygonSettings;
};

export type SurfaceRequest =
  { type: 'start'; width: number; height: number } | { type: 'draw'; images: AtlasDraw[] } | { type: 'finish' };

export type SurfaceResult = { data: Uint8ClampedArray; sprites: AtlasSprite[] };

const getPolygonBounds = (
  points: Uint16Array | undefined,
  crop: { height: number; width: number; x: number; y: number },
  offset = 0
): PolygonBounds => {
  if (!points?.length)
    return { height: crop.height, maxX: crop.width, maxY: crop.height, minX: 0, minY: 0, width: crop.width };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index] - crop.x - offset,
      y = points[index + 1] - crop.y - offset;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { height: maxY - minY, maxX, maxY, minX, minY, width: maxX - minX };
};

const drawPlacement = (
  context: OffscreenCanvasRenderingContext2D,
  bitmap: ImageBitmap,
  settings: ProjectImagePolygonSettings,
  placement: Placement
): AtlasSprite => {
  const { crop, offset } = settings;
  const rotation = placement.rotation ?? (placement.rotated ? 90 : 0);
  const polygon = placement.polygonIndex == null ? undefined : settings.polygons[placement.polygonIndex];
  const bounds = getPolygonBounds(polygon?.points, crop, offset);
  context.save();
  if (rotation === 90) context.translate(placement.x + bounds.maxY, placement.y - bounds.minX);
  else if (rotation === 180) context.translate(placement.x + bounds.maxX, placement.y + bounds.maxY);
  else if (rotation === 270) context.translate(placement.x - bounds.minY, placement.y + bounds.maxX);
  else context.translate(placement.x - bounds.minX, placement.y - bounds.minY);
  if (rotation) context.rotate((rotation * Math.PI) / 180);
  context.beginPath();
  if (polygon) {
    for (let pointIndex = 0; pointIndex < polygon.points.length; pointIndex += 2) {
      const x = polygon.points[pointIndex] - crop.x - offset,
        y = polygon.points[pointIndex + 1] - crop.y - offset;
      if (pointIndex === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
  } else context.rect(0, 0, crop.width, crop.height);
  context.clip();
  context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
  context.restore();
  return {
    height: rotation % 180 === 0 ? bounds.height : bounds.width,
    scaleFix: settings.colorMargin,
    width: rotation % 180 === 0 ? bounds.width : bounds.height,
    x: placement.x,
    y: placement.y
  };
};

export class AtlasSurface {
  readonly #context: OffscreenCanvasRenderingContext2D;
  readonly #sprites: AtlasSprite[] = [];

  constructor(width: number, height: number) {
    const context = new OffscreenCanvas(width, height).getContext('2d', { alpha: true });
    if (!context) throw new Error('Could not create texture atlas image.');
    this.#context = context;
  }

  draw(images: AtlasDraw[]) {
    for (const { bitmap, placements, settings } of images) {
      for (const placement of placements) {
        this.#sprites.push(drawPlacement(this.#context, bitmap, settings, placement));
      }
    }
  }

  finish(width: number, height: number): SurfaceResult {
    return { data: this.#context.getImageData(0, 0, width, height).data, sprites: this.#sprites };
  }
}

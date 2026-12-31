import { packRectangles } from '../../maxrects-packer/adapter/src/rectangles';
import { ATLAS_PADDING, MAX_POWER_OF_TWO_ATLAS_SIZE, type AtlasImage, type AtlasLayout } from './types';

const nextPowerOfTwo = (value: number) => 2 ** Math.ceil(Math.log2(Math.max(32, value)));

/** Packs cropped image dimensions into the smallest fitting power-of-two square. */
export const packQuadAtlasImages = async (images: readonly AtlasImage[]): Promise<AtlasLayout | null> => {
  if (!images.length) return null;
  const rectangles = images.map(({ height, id, width }) => ({
    height: height + ATLAS_PADDING * 2,
    id,
    width: width + ATLAS_PADDING * 2
  }));
  let size = nextPowerOfTwo(
    Math.max(
      Math.ceil(Math.sqrt(rectangles.reduce((total, rectangle) => total + rectangle.width * rectangle.height, 0))),
      ...rectangles.flatMap(({ height, width }) => [height, width])
    )
  );
  while (size <= MAX_POWER_OF_TWO_ATLAS_SIZE) {
    const placements = await packRectangles(rectangles, size, true);
    if (placements)
      return {
        height: size,
        items: placements.map(({ id, rotated, x, y }) => ({
          id,
          localX: 0,
          localY: 0,
          rotated,
          x: x + ATLAS_PADDING,
          y: y + ATLAS_PADDING
        })),
        width: size
      };
    size *= 2;
  }
  return null;
};

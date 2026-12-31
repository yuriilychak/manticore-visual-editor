import { getAlphaCrop, type ProjectImageCrop } from '@manticore/project/image-polygon-settings';

export type AlphaRequest = { bitmap: ImageBitmap; threshold: number; crop?: ProjectImageCrop };

export const inspectPixels = (pixels: ImageData, threshold: number, region?: ProjectImageCrop) => {
  const crop = region ?? getAlphaCrop(pixels, threshold);
  const right = Math.min(pixels.width, crop.x + crop.width);
  const bottom = Math.min(pixels.height, crop.y + crop.height);
  for (let y = Math.max(0, crop.y); y < bottom; y++) {
    for (let x = Math.max(0, crop.x); x < right; x++) {
      if (pixels.data[(y * pixels.width + x) * 4 + 3] < 255) return { crop, cropHasTransparency: true };
    }
  }
  return { crop, cropHasTransparency: false };
};

export const inspectBitmap = ({ bitmap, threshold, crop }: AlphaRequest) => {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not read image alpha.');
  context.drawImage(bitmap, 0, 0);
  return inspectPixels(context.getImageData(0, 0, bitmap.width, bitmap.height), threshold, crop);
};

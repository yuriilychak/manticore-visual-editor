import type { SpriteCrop } from '@manticore/project/types';

// Direct WebCodecs decode avoids Blob creation and a second bitmap allocation.
// Delegate orientation and non-packed formats (including SVG) to Chromium.
export const decodeSprite = async (source: ArrayBuffer, format: string) => {
  const type = format === 'jpg' ? 'image/jpeg' : format === 'svg' ? 'image/svg+xml' : `image/${format}`;
  if (type === 'image/svg+xml') {
    // Chromium rasterizes SVG image elements to premultiplied pixels, even
    // with createImageBitmap's premultiplyAlpha option set to 'none'.
    const image = new Image();
    const url = URL.createObjectURL(new Blob([source], { type }));
    try {
      image.src = url;
      await image.decode();
      return { frame: new VideoFrame(image, { timestamp: 0 }), premultiplied: true };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (typeof ImageDecoder !== 'undefined' && ['png', 'webp', 'bmp', 'gif'].includes(format)) {
    try {
      const decoder = new ImageDecoder({ data: source, type });
      try {
        const { image } = await decoder.decode({ frameIndex: 0 });
        const oriented = image as VideoFrame & { rotation?: number; flip?: boolean };
        if (
          !oriented.rotation &&
          !oriented.flip &&
          image.codedWidth === image.displayWidth &&
          image.codedHeight === image.displayHeight &&
          ['RGBA', 'BGRA', 'RGBX', 'BGRX'].includes(image.format ?? '')
        ) {
          return { frame: image, premultiplied: false };
        }
        image.close();
      } finally {
        decoder.close();
      }
    } catch {
      // Some valid imports (e.g. a mismatched MIME type) require browser format detection.
    }
  }
  const bitmap = await createImageBitmap(new Blob([source], { type }), { premultiplyAlpha: 'none' });
  try {
    return { frame: new VideoFrame(bitmap, { timestamp: 0 }), premultiplied: false };
  } finally {
    bitmap.close();
  }
};

// The first byte tells the native rasterizer how to normalize the packed crop.
// Preserve faint straight RGB instead of converting through premultiplied RGBA.
export async function readSpriteCrop(frame: VideoFrame, { x, y, width, height }: SpriteCrop, premultiplied: boolean) {
  const rect = { x, y, width, height };
  const format = frame.format;
  const packed =
    (format === 'BGRA' || format === 'RGBA' || format === 'BGRX' || format === 'RGBX') &&
    frame.colorSpace.primaries === 'bt709' &&
    frame.colorSpace.transfer === 'iec61966-2-1';
  const bytes = new Uint8Array(1 + width * height * 4);
  bytes[0] = packed ? Number(format.startsWith('B')) + 2 * Number(format.endsWith('X')) : 0;
  if (premultiplied) bytes[0] |= 4;
  await frame.copyTo(bytes.subarray(1), packed ? { rect } : { rect, format: 'RGBA', colorSpace: 'srgb' });
  return bytes;
}

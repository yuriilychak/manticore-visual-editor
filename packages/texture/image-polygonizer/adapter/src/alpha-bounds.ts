import type { AlphaBounds, AlphaRegion } from './types';

/** Find pixels whose alpha exceeds threshold in an RGBA buffer region. */
export function findAlphaBounds(
    data: Uint8Array | Uint8ClampedArray,
    imageWidth: number,
    region: AlphaRegion,
    threshold = 0,
): AlphaBounds {
    let minX = region.width;
    let minY = region.height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < region.height; y++) {
        for (let x = 0; x < region.width; x++) {
            if (data[((region.y + y) * imageWidth + region.x + x) * 4 + 3] > threshold) {
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        }
    }

    return maxX < 0
        ? { x: region.width, y: region.height, width: 0, height: 0 }
        : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Bounds and offset of the opaque portion of an RGBA image. */
export interface TrimImageInfo {
  width: number
  height: number
  trimOffsetTop: number
  trimOffsetLeft: number
}

export default function trimTransparentPixels(
  imageData: ImageData,
  threshold = 0,
): TrimImageInfo {
  return trimTransparentPixelsFromRegion(
    imageData.data,
    imageData.width,
    0,
    0,
    imageData.width,
    imageData.height,
    threshold,
  )
}

/**
 * Find opaque bounds in a region of an RGBA buffer without allocating an
 * intermediate ImageData object. Offsets are expressed for canvas drawImage.
 */
export function trimTransparentPixelsFromRegion(
  data: Uint8ClampedArray,
  fullWidth: number,
  regionX: number,
  regionY: number,
  regionWidth: number,
  regionHeight: number,
  threshold = 0,
): TrimImageInfo {
  let topTrim = 0
  let bottomTrim = 0
  let leftTrim = 0
  let rightTrim = 0
  let transparentTop = true
  let transparentBottom = true
  let transparentLeft = true
  let transparentRight = true

  verticalLoop: for (let y = 0; y < regionHeight; y++) {
    for (let x = 0; x < regionWidth; x++) {
      if (transparentTop) {
        const index = ((regionY + y) * fullWidth + regionX + x) * 4 + 3
        if (data[index] > threshold) transparentTop = false
      }
      if (transparentBottom) {
        const index = ((regionY + regionHeight - y - 1) * fullWidth + regionX + x) * 4 + 3
        if (data[index] > threshold) transparentBottom = false
      }
      if (!transparentTop && !transparentBottom) break verticalLoop
    }
    if (transparentTop) topTrim++
    if (transparentBottom) bottomTrim++
  }

  if (topTrim + bottomTrim >= regionHeight) {
    return { trimOffsetLeft: -regionWidth, trimOffsetTop: -regionHeight, width: 0, height: 0 }
  }

  const effectiveHeight = regionHeight - bottomTrim
  horizontalLoop: for (let x = 0; x < regionWidth; x++) {
    for (let y = topTrim; y < effectiveHeight; y++) {
      if (transparentLeft) {
        const index = ((regionY + y) * fullWidth + regionX + x) * 4 + 3
        if (data[index] > threshold) transparentLeft = false
      }
      if (transparentRight) {
        const index = ((regionY + y) * fullWidth + regionX + regionWidth - x - 1) * 4 + 3
        if (data[index] > threshold) transparentRight = false
      }
      if (!transparentLeft && !transparentRight) break horizontalLoop
    }
    if (transparentLeft) leftTrim++
    if (transparentRight) rightTrim++
  }

  return {
    trimOffsetLeft: -leftTrim,
    trimOffsetTop: -topTrim,
    width: regionWidth - leftTrim - rightTrim,
    height: regionHeight - topTrim - bottomTrim,
  }
}

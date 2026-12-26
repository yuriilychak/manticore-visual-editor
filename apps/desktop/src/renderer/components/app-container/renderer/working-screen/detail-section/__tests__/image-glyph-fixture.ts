import { generateImageGlyphUid } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/glyph-store'
import type { ImageGlyphData } from '../bitmap-font-details/edit-bitmap-font-dialog/editor/store/legend/types'

export function createImageGlyph(letter: string): ImageGlyphData {
  return {
    type: 'image' as const,
    letter,
    uid: generateImageGlyphUid(),
    selected: false,
    scale: 1,
    effectFlags: 0,
    rawSource: null,
    source: null,
    naturalWidth: 0,
    naturalHeight: 0,
    naturalTrimOffsetLeft: 0,
    naturalTrimOffsetTop: 0,
    x: 0,
    y: 0,
    page: -1,
    width: 0,
    height: 0,
    fontWidth: 0,
    fontHeight: 0,
    trimOffsetTop: 0,
    trimOffsetLeft: 0,
    canvasX: 0,
    canvasY: 0,
    kerning: {},
    adjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
  }
}

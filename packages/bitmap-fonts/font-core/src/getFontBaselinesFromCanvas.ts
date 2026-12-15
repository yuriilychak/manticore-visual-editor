import createCanvasFontString from './createCanvasFontString.js'

export interface FontBaselinesFromCanvas {
  middle: number
  hanging: number
  top: number
  alphabetic: number
  ideographic: number
  bottom: number
  lineHeight: number
}

export interface CanvasFontStyle {
  fontFamily: string
  fontSize: number
}

let canvas: HTMLCanvasElement

/** Measure browser text-baseline offsets for a font. */
export default function getFontBaselinesFromCanvas(
  text: string,
  styleConfig: CanvasFontStyle,
): FontBaselinesFromCanvas {
  if (!canvas) canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Failed to get 2D context from canvas')

  const testText = (!text || text.trim() === '' ? 'Ag' : text).substring(0, 20)
  canvas.width = 1000
  canvas.height = 1000
  context.font = createCanvasFontString(styleConfig)
  context.textAlign = 'left'

  context.textBaseline = 'middle'
  const middle = context.measureText(testText)
  context.textBaseline = 'hanging'
  const hanging = context.measureText(testText)
  context.textBaseline = 'top'
  const top = context.measureText(testText)
  context.textBaseline = 'alphabetic'
  const alphabetic = context.measureText(testText)
  context.textBaseline = 'ideographic'
  const ideographic = context.measureText(testText)
  context.textBaseline = 'bottom'
  const bottom = context.measureText(testText)

  return {
    middle: 0,
    hanging: hanging.actualBoundingBoxAscent - middle.actualBoundingBoxAscent,
    top: top.actualBoundingBoxAscent - middle.actualBoundingBoxAscent,
    alphabetic: middle.actualBoundingBoxDescent - alphabetic.actualBoundingBoxDescent,
    ideographic: middle.actualBoundingBoxDescent - ideographic.actualBoundingBoxDescent,
    bottom: middle.actualBoundingBoxDescent - bottom.actualBoundingBoxDescent,
    lineHeight: Math.max(
      1,
      Math.max(
        middle.actualBoundingBoxAscent + middle.actualBoundingBoxDescent,
        alphabetic.actualBoundingBoxAscent + alphabetic.actualBoundingBoxDescent,
      ) / styleConfig.fontSize,
    ),
  }
}

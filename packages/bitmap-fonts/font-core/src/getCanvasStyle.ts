import type { Canvas2DContext } from './types.js'
import getPointOnCircle from './getPointOnCircle.js'

export interface CanvasStyleConfig {
  type: number
  color: string
  gradient: {
    type: number
    palette: Array<{ offset: number; color: string }>
    angle: number
  }
  patternTexture: { repetition: string; scale: number }
  patternImage?: HTMLImageElement | null
}

/** Build a Canvas 2D fill/stroke style from a renderer-neutral style config. */
export default function getCanvasStyle(
  context: Canvas2DContext,
  x: number,
  y: number,
  width: number,
  height: number,
  config: CanvasStyleConfig,
  patternImage?: HTMLImageElement | null,
): string | CanvasGradient | CanvasPattern {
  if (config.type === 0) return config.color
  if (config.type === 1) {
    const { type, palette, angle } = config.gradient
    const centerX = x + width / 2
    const centerY = y + height / 2
    const radius = Math.max(width, height) / 2
    const gradient = type === 0
      ? (() => {
          const start = getPointOnCircle(centerX, centerY, radius, angle + 180)
          const end = getPointOnCircle(centerX, centerY, radius, angle)
          return context.createLinearGradient(start.x, start.y, end.x, end.y)
        })()
      : context.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius)
    palette.forEach(({ offset, color }) => gradient.addColorStop(offset, color))
    return gradient
  }

  const image = patternImage ?? config.patternImage ?? null
  if (!image) return 'rgba(0,0,0,0)'
  const pattern = context.createPattern(image, config.patternTexture.repetition)
  if (!pattern) return 'rgba(0,0,0,0)'
  pattern.setTransform(new DOMMatrix().scale(config.patternTexture.scale).translate(x, y))
  return pattern
}

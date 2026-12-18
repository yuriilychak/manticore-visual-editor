import { renderImageGlyphEffects } from '../store/legend/imageGlyphEffects'
import type { StyleData } from '../store/legend/stores/styleStore'

interface Request {
  id: number
  source: ImageBitmap
  flags: number
  scale: number
  style: Pick<StyleData, 'fill' | 'stroke' | 'shadow' | 'innerShadow'>
  fillPattern: ImageBitmap | null
  strokePattern: ImageBitmap | null
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, source, flags, scale, style, fillPattern, strokePattern } = data
  try {
    const raw = new OffscreenCanvas(source.width, source.height)
    raw.getContext('2d', { willReadFrequently: true })!.drawImage(source, 0, 0)
    const result = renderImageGlyphEffects(raw as unknown as HTMLCanvasElement, flags, style as StyleData, scale, {
      fill: fillPattern,
      stroke: strokePattern,
    })
    const bitmap = (result.canvas as unknown as OffscreenCanvas).transferToImageBitmap()
    self.postMessage({ id, bitmap, padding: result.padding }, { transfer: [bitmap] })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  } finally {
    source.close()
    fillPattern?.close()
    strokePattern?.close()
  }
}

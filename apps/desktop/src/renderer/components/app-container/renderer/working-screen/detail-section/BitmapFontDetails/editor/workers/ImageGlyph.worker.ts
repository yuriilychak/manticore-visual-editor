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

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const { id, source, flags, scale, style, fillPattern, strokePattern } = data
  try {
    const raw = new OffscreenCanvas(source.width, source.height)
    raw.getContext('2d', { willReadFrequently: true })!.drawImage(source, 0, 0)
    const result = await renderImageGlyphEffects(raw, flags, style as StyleData, scale, {
      fill: fillPattern,
      stroke: strokePattern,
    })
    const bitmap = result.canvas.transferToImageBitmap()
    const transfer: Transferable[] = [bitmap]
    if (result.binary) transfer.push(result.binary.buffer)
    self.postMessage({ id, bitmap, padding: result.padding, binary: result.binary }, { transfer })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  } finally {
    source.close()
    fillPattern?.close()
    strokePattern?.close()
  }
}

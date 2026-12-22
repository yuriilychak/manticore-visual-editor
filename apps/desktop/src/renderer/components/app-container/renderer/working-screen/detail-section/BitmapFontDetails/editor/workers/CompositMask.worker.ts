export {}

type Request = {
  id: number
  source: ImageBitmap
  kind: 'blur' | 'innerShadow'
  blur: number
  offsetX: number
  offsetY: number
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, source, kind, blur, offsetX, offsetY } = data
  try {
    let canvas: OffscreenCanvas
    if (kind === 'blur') {
      const radius = Math.ceil(blur * 3)
      canvas = new OffscreenCanvas(source.width + radius * 2, source.height + radius * 2)
      const ctx = canvas.getContext('2d')!
      ctx.filter = `blur(${blur}px)`
      ctx.drawImage(source, radius, radius)
      ctx.filter = 'none'
      ctx.globalCompositeOperation = 'source-in'
      ctx.fillStyle = 'rgba(255,255,255,1)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else {
      const pad = Math.ceil(blur * 3 + Math.max(Math.abs(offsetX), Math.abs(offsetY)) + 1)
      const inverse = new OffscreenCanvas(source.width + pad * 2, source.height + pad * 2)
      const inverseCtx = inverse.getContext('2d')!
      inverseCtx.fillStyle = 'rgba(255,255,255,1)'
      inverseCtx.fillRect(0, 0, inverse.width, inverse.height)
      inverseCtx.globalCompositeOperation = 'destination-out'
      inverseCtx.drawImage(source, pad, pad)
      canvas = new OffscreenCanvas(source.width, source.height)
      const ctx = canvas.getContext('2d')!
      ctx.filter = blur > 0 ? `blur(${blur}px)` : 'none'
      ctx.drawImage(inverse, offsetX - pad, offsetY - pad)
      ctx.filter = 'none'
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(source, 0, 0)
      ctx.globalCompositeOperation = 'source-in'
      ctx.fillStyle = 'rgba(255,255,255,1)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    const bitmap = canvas.transferToImageBitmap()
    self.postMessage({ id, bitmap }, { transfer: [bitmap] })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  } finally {
    source.close()
  }
}

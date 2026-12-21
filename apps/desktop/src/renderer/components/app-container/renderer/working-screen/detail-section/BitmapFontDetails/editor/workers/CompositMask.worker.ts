export {}

type Request = {
  id: number
  source: ImageBitmap
  kind: 'blur' | 'innerShadow' | 'gradient'
  blur: number
  offsetX: number
  offsetY: number
  gradient?: { type: number; angle: number; offsets: number[]; index: number; base: number }
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, source, kind, blur, offsetX, offsetY, gradient } = data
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
    } else if (kind === 'gradient' && gradient) {
      canvas = new OffscreenCanvas(source.width, source.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(source, 0, 0)
      ctx.globalCompositeOperation = 'destination-in'
      const centerX = canvas.width / 2
      const centerY = canvas.height / 2
      const radius = Math.max(canvas.width, canvas.height) / 2
      const point = (angle: number) => ({ x: centerX + radius * Math.cos(Math.PI * angle / 180), y: centerY + radius * Math.sin(Math.PI * angle / 180) })
      const start = point(gradient.angle + 180)
      const end = point(gradient.angle)
      const paint = gradient.type === 0
        ? ctx.createLinearGradient(start.x, start.y, end.x, end.y)
        : ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius)
      gradient.offsets.forEach((offset, index) => paint.addColorStop(offset,
        (gradient.index > gradient.base ? index >= gradient.index : index <= gradient.index)
          ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0)'))
      ctx.fillStyle = paint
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

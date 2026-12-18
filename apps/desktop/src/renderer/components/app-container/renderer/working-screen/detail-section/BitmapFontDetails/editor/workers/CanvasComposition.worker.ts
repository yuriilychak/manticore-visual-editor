export interface DrawCommand {
  source: number
  sx: number
  sy: number
  sw: number
  sh: number
  dx: number
  dy: number
  dw: number
  dh: number
}

interface Request {
  id: number
  width: number
  height: number
  sources: ImageBitmap[]
  commands: DrawCommand[]
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, width, height, sources, commands } = data
  try {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')!
    for (const command of commands) {
      context.drawImage(sources[command.source], command.sx, command.sy, command.sw, command.sh,
        command.dx, command.dy, command.dw, command.dh)
    }
    const bitmap = canvas.transferToImageBitmap()
    self.postMessage({ id, bitmap }, { transfer: [bitmap] })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  } finally {
    for (const source of sources) source.close()
  }
}

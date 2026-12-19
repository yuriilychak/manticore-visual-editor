import { packAuto, type PackableRectangle } from 'maxrects-packer/rectangles'

interface Rectangle extends PackableRectangle {
  width: number
  height: number
  x: number
  y: number
  letter: string
}

// eslint-disable-next-line no-restricted-globals
const ctx: Worker = self as unknown as Worker
ctx.addEventListener(
  'message',
  function converter(msg) {
    try {
      const { data } = msg
      if (data.length <= 0) {
        ctx.postMessage([])
      } else if (data.length === 1) {
        const rect = data[0] as Rectangle
        rect.x = 0
        rect.y = 0
        ctx.postMessage([rect])
      } else {
        const list = packAuto(data as Rectangle[])
        ctx.postMessage(list)
      }
    } catch (e) {
      ctx.postMessage({ error: String(e) })
    }
  },
  false,
)

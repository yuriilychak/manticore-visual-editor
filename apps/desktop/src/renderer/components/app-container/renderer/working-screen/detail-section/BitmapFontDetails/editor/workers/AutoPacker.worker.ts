import { type PackableRectangle, packAuto } from 'maxrects-packer/rectangles'

interface Rectangle extends PackableRectangle {
  width: number
  height: number
  x: number
  y: number
  letter: string
}


const ctx: Worker = self as unknown as Worker
ctx.addEventListener(
  'message',
  async function converter(msg) {
    try {
      const { data } = msg
      if (data.length <= 0) {
        ctx.postMessage([])
      } else {
        const list = await packAuto(data as Rectangle[])
        ctx.postMessage(list)
      }
    } catch (e) {
      ctx.postMessage({ error: String(e) })
    }
  },
  false,
)

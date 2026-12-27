import { zoomAtPoint } from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/hooks/zoom-at-point'

test('zoom keeps the canvas point under the pointer fixed', () => {
  const before = { scale: 2, offsetX: 13, offsetY: -7 }
  const pointer = { x: 120, y: -45 }
  const after = zoomAtPoint(before.scale, before.offsetX, before.offsetY, 1.5, pointer.x, pointer.y)

  expect(after.scale).toBe(3)
  expect(pointer.x / before.scale - before.offsetX).toBeCloseTo(pointer.x / after.scale - after.offsetX)
  expect(pointer.y / before.scale - before.offsetY).toBeCloseTo(pointer.y / after.scale - after.offsetY)
})

test('zoom respects limits while keeping the pointer fixed', () => {
  const after = zoomAtPoint(9, 0, 0, 2, 100, 0)
  expect(after.scale).toBe(10)
  expect(after.offsetX).toBeCloseTo(100 * (1 / 10 - 1 / 9))
  expect(after.offsetY).toBe(0)
})

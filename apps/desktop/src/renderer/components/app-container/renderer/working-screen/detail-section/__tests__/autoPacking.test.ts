import { expect, test } from '@jest/globals'
import { packAuto } from '../../../../../../../../../../packages/bitmap-fonts/atlas-core/src/packing'

test('automatic MaxRects packing fits a power-of-two square without overlaps', () => {
  const rectangles = [
    { id: 1, width: 8, height: 8, x: 0, y: 0 },
    { id: 2, width: 8, height: 8, x: 0, y: 0 },
    { id: 3, width: 8, height: 8, x: 0, y: 0 },
    { id: 4, width: 8, height: 8, x: 0, y: 0 },
  ]

  const packed = packAuto(rectangles)

  expect(packed).toHaveLength(rectangles.length)
  expect(packed.map(({ id }) => id).sort()).toEqual([1, 2, 3, 4])
  packed.forEach((rectangle, index) => {
    expect(rectangle.x).toBeGreaterThanOrEqual(0)
    expect(rectangle.y).toBeGreaterThanOrEqual(0)
    expect(rectangle.x + rectangle.width).toBeLessThanOrEqual(16)
    expect(rectangle.y + rectangle.height).toBeLessThanOrEqual(16)
    packed.slice(index + 1).forEach((other) => {
      const overlaps = rectangle.x < other.x + other.width &&
        rectangle.x + rectangle.width > other.x &&
        rectangle.y < other.y + other.height &&
        rectangle.y + rectangle.height > other.y
      expect(overlaps).toBe(false)
    })
  })
})

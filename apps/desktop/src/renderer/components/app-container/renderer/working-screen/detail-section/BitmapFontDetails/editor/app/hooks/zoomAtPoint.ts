export function zoomAtPoint(scale: number, offsetX: number, offsetY: number, factor: number, x: number, y: number) {
  const nextScale = Math.max(0.01, Math.min(10, scale * factor))
  return {
    scale: nextScale,
    offsetX: offsetX + x * (1 / nextScale - 1 / scale),
    offsetY: offsetY + y * (1 / nextScale - 1 / scale),
  }
}

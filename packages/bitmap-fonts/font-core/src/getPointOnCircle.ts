export interface Point {
  x: number
  y: number
}

/** Return a point on a circle for a clockwise angle in degrees. */
export default function getPointOnCircle(
  x: number,
  y: number,
  radius: number,
  angle: number,
): Point {
  return {
    x: x + radius * Math.cos((Math.PI / 180) * angle),
    y: y + radius * Math.sin((Math.PI / 180) * angle),
  }
}

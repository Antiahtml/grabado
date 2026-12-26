export type Point = [number, number]

/** Tramo de contorno: una recta o una curva de Bézier cúbica. */
export type Segment = { line: boolean; p: [Point, Point, Point, Point] }

/** Contorno cerrado. El material queda siempre a la izquierda del sentido de avance. */
export type Loop = Segment[]

export const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
export const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]
export const scale = (a: Point, k: number): Point => [a[0] * k, a[1] * k]
export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]
export const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const unit = (a: Point): Point => {
  const l = Math.hypot(a[0], a[1]) || 1
  return [a[0] / l, a[1] / l]
}

export function bezier(p: Segment['p'], t: number): Point {
  const u = 1 - t
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return [
    a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0],
    a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1],
  ]
}

export function signedArea(points: Point[]): number {
  let s = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) s += cross(points[j], points[i])
  return s / 2
}

/** Convierte un contorno en polígono con un error máximo dado, sin repetir el punto final. */
export function flatten(loop: Loop, tolerance: number): Point[] {
  const out: Point[] = []
  for (const s of loop) {
    out.push(s.p[0])
    if (s.line) continue
    const [a, b, c, d] = s.p
    const bend = Math.max(
      Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]),
      Math.hypot(b[0] - 2 * c[0] + d[0], b[1] - 2 * c[1] + d[1]),
    )
    const n = Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance)))
    for (let i = 1; i < n; i++) out.push(bezier(s.p, i / n))
  }
  return out
}

export function contains(polygon: Point[], [x, y]: Point): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

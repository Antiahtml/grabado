import { cross, flatten, sub, type Loop, type Point } from './geometry.ts'

/** Parejas de contornos que se cruzan (o un contorno consigo mismo). Un sólido válido no tiene ninguna. */
export const findCrossings = (loops: Loop[], tolerance = 0.01): [number, number][] =>
  crossingSides(loops.map((l) => flatten(l, tolerance))).map(([a, b]) => [a.loop, b.loop])

interface Side { a: Point; b: Point; loop: number; i: number; n: number }

/** Parejas de lados que se cruzan en una lista de polígonos. */
export function crossingSides(polygons: Point[][]): [Side, Side][] {
  const segs: Side[] = []
  polygons.forEach((pts, loop) => {
    pts.forEach((a, i) => segs.push({ a, b: pts[(i + 1) % pts.length], loop, i, n: pts.length }))
  })
  const cell = 0.5
  const grid = new Map<string, number[]>()
  segs.forEach(({ a, b }, id) => {
    for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.floor(Math.max(a[0], b[0]) / cell); x++) {
      for (let y = Math.floor(Math.min(a[1], b[1]) / cell); y <= Math.floor(Math.max(a[1], b[1]) / cell); y++) {
        const key = `${x},${y}`
        const list = grid.get(key)
        if (list) list.push(id)
        else grid.set(key, [id])
      }
    }
  })
  const found = new Map<string, [Side, Side]>()
  for (const list of grid.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const s = segs[list[i]], t = segs[list[j]]
      if (s.loop === t.loop && [1, s.n - 1].includes(Math.abs(s.i - t.i))) continue
      const d = sub(s.b, s.a), e = sub(t.b, t.a)
      const o1 = cross(d, sub(t.a, s.a)), o2 = cross(d, sub(t.b, s.a))
      const o3 = cross(e, sub(s.a, t.a)), o4 = cross(e, sub(s.b, t.a))
      if (o1 * o2 < 0 && o3 * o4 < 0) found.set(`${list[i]}-${list[j]}`, [s, t])
    }
  }
  return [...found.values()]
}

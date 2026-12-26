import earcut from 'earcut'
import { flatten, type Point } from './geometry.ts'
import { plateSides, usedLoops, type Plate } from './plate.ts'

/** Lados con los que se aproxima cada agujero redondo. */
const SIDES = 32

type Vec = [number, number, number]

/** Triángulos de la matriz. `tolerance` es el error máximo de las curvas, en milímetros. */
export function toTriangles(plate: Plate, tolerance = 0.01): Vec[][] {
  const { width: w, height: h, base, relief } = plate
  const out: Vec[][] = []
  const flat = new Map(usedLoops(plate).map((i) => [i, flatten(plate.loops[i], tolerance)]))
  const rect: Point[] = [[0, 0], [w, 0], [w, h], [0, h]]
  const at = ([x, y]: Point, z: number): Vec => [x, y, z]
  const walls = (ring: Point[], z0: number, z1: number) => ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]
    out.push([at(a, z0), at(b, z0), at(b, z1)], [at(a, z0), at(b, z1), at(a, z1)])
  })
  /** Rellena un contorno con huecos. `place` lleva cada punto plano a su sitio en el espacio. */
  const fill = (rings: Point[][], place: (p: Point) => Vec, flip = false) => {
    const all = rings.flat()
    const holes: number[] = []
    let n = rings[0].length
    for (const r of rings.slice(1)) { holes.push(n); n += r.length }
    // El triangulador omite los vértices alineados y dejaría aristas abiertas: decide con las
    // coordenadas desviadas una millonésima, pero los triángulos usan las exactas.
    const near = all.map(([x, y], i): Point => [x + ((i * 0.618) % 1) * 1e-6, y + ((i * 0.414) % 1) * 1e-6])
    const t = earcut(near.flat(), holes)
    for (let i = 0; i < t.length; i += 3) {
      const corner = [t[i], t[i + 1], t[i + 2]]
      const [a, b, c] = corner.map((v) => all[v])
      const [p, q, r] = corner.map((v) => near[v])
      const ccw = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0
      out.push(ccw !== flip ? [place(a), place(b), place(c)] : [place(a), place(c), place(b)])
    }
  }
  const cap = (rings: Point[][], z: number, flip = false) => fill(rings, (p) => at(p, z), flip)

  for (const { a, b, length, dir: [dx, dy], holes } of plateSides(plate)) {
    if (!holes.length) {
      out.push([at(a, 0), at(b, 0), at(b, base)], [at(a, 0), at(b, base), at(a, base)])
      continue
    }
    const inward = (deep: number) => ([u, z]: Point): Vec => [a[0] + dx * u - dy * deep, a[1] + dy * u + dx * deep, z]
    const circles = holes.map((s) => Array.from({ length: SIDES }, (_, i): Point => {
      const t = (i * 2 * Math.PI) / SIDES
      return [s.at + s.radius * Math.cos(t), s.z + s.radius * Math.sin(t)]
    }))
    fill([[[0, 0], [length, 0], [length, base], [0, base]], ...circles], inward(0))
    circles.forEach((c, k) => {
      const open = inward(0), end = inward(holes[k].depth)
      c.forEach((p, i) => {
        const q = c[(i + 1) % SIDES]
        out.push([open(p), open(q), end(q)], [open(p), end(q), end(p)])
      })
      fill([c], end)
    })
  }
  const { shapes = [], depth = 0 } = plate.engraving ?? {}
  cap([rect, ...shapes], 0, true)
  for (const s of shapes) {
    walls(s, 0, depth)
    cap([s], depth, true)
  }
  for (const ring of flat.values()) walls(ring, base, base + relief)
  for (const r of plate.raised) cap([r.outer, ...r.inner].map((i) => flat.get(i)!), base + relief)
  for (const r of plate.floor) {
    cap([r.outer < 0 ? rect : flat.get(r.outer)!, ...r.inner.map((i) => flat.get(i)!)], base)
  }
  return out
}

export function toStl(triangles: Vec[][]): Uint8Array {
  const buffer = new ArrayBuffer(84 + triangles.length * 50)
  const view = new DataView(buffer)
  view.setUint32(80, triangles.length, true)
  triangles.forEach(([a, b, c], i) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    ;[n[0] / l, n[1] / l, n[2] / l, ...a, ...b, ...c].forEach((x, k) => view.setFloat32(84 + i * 50 + k * 4, x, true))
  })
  return new Uint8Array(buffer)
}

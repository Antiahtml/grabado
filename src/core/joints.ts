import { crossingSides, findCrossings } from './check.ts'
import { clipLoops, crossings, part } from './clip.ts'
import { bezier, contains, cross, dist, flatten, signedArea, sub, type Loop, type Point, type Segment } from './geometry.ts'
import type { Plate } from './plate.ts'
import type { Size } from './settings.ts'
import { distances, grow, raster, ROUNDING } from './silhouette.ts'
import { trace } from './trace.ts'

/** Celdas del lado mayor y tamaño mínimo de celda, en milímetros. */
const CELLS = 1200, MIN_CELL = 0.15
/** Cuánto rodeo admite la unión entre dos trozos, en mm: a más, más ancha. */
const SLACK = 3
/** Los huecos de una unión más pequeños que esto, en mm², se rellenan. */
const MIN_HOLE = 25
/** Error admitido, en mm, en el borde de las uniones: queda detrás y así los archivos pesan menos. */
const COARSE = 0.2
/** Las uniones no llegan al canto de la matriz. */
const INSET = 0.05
/** Anchura media mínima, en mm, de cada trozo de unión que asoma: más fino se confunde con el error de las curvas. */
const SLIVER = 0.05
/** Distancia mínima, en mm, entre un cruce y los extremos de su tramo. */
const CLEAR = 5e-4

export interface Joints {
  /** Contornos de las uniones, con lados rectos. */
  loops: Loop[]
  /** Distancia que salva cada unión automática, en milímetros. */
  gaps: number[]
  /** Tramo más largo sin líneas debajo de cada unión hecha a mano. */
  spans: number[]
  /** Uniones hechas a mano que no tocan ninguna línea: no se añaden. */
  idle: number[]
}

/** Unión hecha a mano: de un punto a otro, con los extremos redondos. En milímetros. */
export interface Strip { a: Point; b: Point; width: number }

/** Partes del dibujo que no se tocan: cada una con su borde y sus huecos. */
const partsOf = (plate: Plate) => plate.raised.map((r) => [r.outer, ...r.inner].map((i) => plate.loops[i]))

/**
 * Junta las uniones hechas a mano y, con `auto`, une los trozos que sigan sueltos con el menor recorrido
 * posible: cada uno con el que tiene más cerca.
 */
export function findJoints(plate: Plate, strips: Strip[] = [], auto = true): Joints {
  const parts = partsOf(plate).map((loops) => ({ loops, area: signedArea(flatten(loops[0], 0.05)) }))
    .sort((a, b) => b.area - a.area).map((p) => p.loops)
  const spans: number[] = [], idle: number[] = []
  if (!parts.length || (!strips.length && (!auto || parts.length < 2))) return { loops: [], gaps: [], spans, idle }
  const cell = Math.max(MIN_CELL, Math.max(plate.width, plate.height) / CELLS), rounding = Math.max(ROUNDING, 3 * cell), pad = rounding + 3 * cell
  const w = Math.ceil((plate.width + 2 * pad) / cell), h = Math.ceil((plate.height + 2 * pad) / cell)
  const own = new Int32Array(w * h)
  // De mayor a menor: si dos comparten celda, se queda con ella el pequeño.
  parts.forEach((loops, i) => raster(loops, w, h, cell, pad, own, i + 1))

  // Donde se tocan las zonas de influencia de dos trozos está el paso más corto entre ellos.
  const nearest = own.slice(), far = distances(own, w, h, nearest)
  const pairs = new Map<number, { a: number; b: number; d: number }>()
  const meet = (p: number, q: number) => {
    const a = Math.min(nearest[p], nearest[q]), b = Math.max(nearest[p], nearest[q])
    if (a === b) return
    const d = Math.sqrt(far[p]) + Math.sqrt(far[q]) + 1, key = a * (parts.length + 1) + b, seen = pairs.get(key)
    if (!seen) pairs.set(key, { a, b, d })
    else if (d < seen.d) seen.d = d
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x
    if (x + 1 < w) meet(p, p + 1)
    if (y + 1 < h) meet(p, p + w)
  }
  const box = parts.map(() => [w, h, 0, 0])
  own.forEach((id, p) => {
    if (!id) return
    const b = box[id - 1], x = p % w, y = (p - x) / w
    if (x < b[0]) b[0] = x
    if (y < b[1]) b[1] = y
    if (x > b[2]) b[2] = x
    if (y > b[3]) b[3] = y
  })
  const group = parts.map((_, i) => i)
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])))
  const field = new Float64Array(w * h).fill(-10), gaps: number[] = []
  const slack = Math.max(SLACK / cell, 4)
  strips.forEach((strip, index) => {
    const [a, b] = [strip.a, strip.b].map(([x, y]): Point => [(x + pad) / cell, h - (y + pad) / cell])
    const half = strip.width / 2 / cell, ab = sub(b, a), length = Math.hypot(...ab) || 1
    const inside: [number, number][] = [], touched = new Set<number>()
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - half)); y <= Math.min(h - 1, Math.max(a[1], b[1]) + half); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - half)); x <= Math.min(w - 1, Math.max(a[0], b[0]) + half); x++) {
        const q: Point = [x + 0.5 - a[0], y + 0.5 - a[1]]
        const along = Math.min(1, Math.max(0, (q[0] * ab[0] + q[1] * ab[1]) / length ** 2))
        const v = half - Math.hypot(q[0] - along * ab[0], q[1] - along * ab[1])
        if (v <= 0) continue
        inside.push([y * w + x, v])
        if (own[y * w + x]) touched.add(own[y * w + x])
      }
    }
    if (!touched.size) { idle.push(index); return }
    for (const [p, v] of inside) field[p] = Math.max(field[p], v)
    // Lo que ya une a mano no hace falta unirlo otra vez.
    const [first, ...others] = touched
    for (const id of others) group[root(id - 1)] = root(first - 1)
    let run = 0, longest = 0
    for (let k = 0; k <= length; k++) {
      const x = Math.floor(a[0] + (ab[0] * k) / length), y = Math.floor(a[1] + (ab[1] * k) / length)
      run = x < 0 || y < 0 || x >= w || y >= h || own[y * w + x] ? 0 : run + 1
      longest = Math.max(longest, run)
    }
    spans.push(longest * cell)
  })
  for (const { a, b, d } of auto ? [...pairs.values()].sort((p, q) => p.d - q.d) : []) {
    if (root(a - 1) === root(b - 1)) continue
    group[root(a - 1)] = root(b - 1)
    // La unión son los puntos por los que se pasa de un trozo a otro sin apenas rodeo.
    const reach = Math.ceil(2 * (d + slack)), A = box[a - 1], B = box[b - 1]
    const x0 = Math.max(0, Math.max(A[0], B[0]) - reach), x1 = Math.min(w - 1, Math.min(A[2], B[2]) + reach)
    const y0 = Math.max(0, Math.max(A[1], B[1]) - reach), y1 = Math.min(h - 1, Math.min(A[3], B[3]) + reach)
    const ww = x1 - x0 + 1, hh = y1 - y0 + 1
    const to = (id: number) => {
      const mask = new Uint8Array(ww * hh)
      for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) if (own[(y + y0) * w + x + x0] === id) mask[y * ww + x] = 1
      return distances(mask, ww, hh)
    }
    const da = to(a), db = to(b)
    let least = Infinity
    for (let i = 0; i < da.length; i++) least = Math.min(least, (da[i] = Math.sqrt(da[i]) + Math.sqrt(db[i])))
    for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
      const p = (y + y0) * w + x + x0, v = least + slack - da[y * ww + x]
      if (v > field[p]) field[p] = v
    }
    gaps.push(least * cell)
  }
  const traced = trace({ width: w, height: h, data: grow(Uint8Array.from(field, (v) => (v > 0 ? 1 : 0)), w, h, 0, rounding / cell) },
    { threshold: 128, blur: 0, tolerance: 0.5, minArea: 1, widthMm: w * cell, mirror: false })
    .map((l) => l.map((s): Segment => ({ line: s.line, p: s.p.map(([x, y]) => [x - pad, y - pad]) as Segment['p'] })))
    .filter((l) => { const area = signedArea(flatten(l, 0.05)); return area > 0 || area < -MIN_HOLE })
  const { width, height } = plate
  const loops = clipLoops(traced, { x: 0, y: 0, width, height }, { width: Infinity, height: Infinity }, INSET, true)
  return { loops: loops.map((l) => polygon(flatten(l, COARSE))), gaps, spans, idle }
}

const polygon = (q: Point[]): Loop => q.map((a, i) => {
  const b = q[(i + 1) % q.length]
  return { line: true, p: [a, a, b, b] }
})

/** Tramo de un borde, recorrido en su sentido o al contrario. */
export interface Step { piece: number; back: boolean }
export interface FusedBody {
  /** Tramos de pared, entre dos alturas. */
  walls: { piece: number; z0: number; z1: number }[]
  caps: { z: number; up: boolean; rings: Step[][] }[]
  /** Contornos del dibujo que contiene. */
  ink: number[]
}
/** Líneas y uniones convertidas en un mismo material, sin partes superpuestas. */
export interface Fused {
  pieces: Segment[]
  bodies: FusedBody[]
  /** Altura de las uniones y superficie que ocupan fuera de las líneas. */
  height: number
  area: number
}

const key = (q: Point) => `${q[0]},${q[1]}`

interface Hit { t: number; q: Point; enters: boolean }

/** Cruces entre las líneas y las uniones, o los lados que hay que mover un poco porque el cruce es dudoso. */
function meetings(ink: Loop[], rings: Point[][]) {
  const cell = 1, grid = new Map<string, [number, number][]>()
  const cells = (x0: number, y0: number, x1: number, y1: number, visit: (k: string) => void) => {
    for (let x = Math.floor(x0 / cell); x <= Math.floor(x1 / cell); x++) for (let y = Math.floor(y0 / cell); y <= Math.floor(y1 / cell); y++) visit(`${x},${y}`)
  }
  rings.forEach((r, i) => r.forEach((a, j) => {
    const b = r[(j + 1) % r.length]
    cells(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), (k) => {
      const list = grid.get(k)
      if (list) list.push([i, j])
      else grid.set(k, [[i, j]])
    })
  }))
  const onInk = ink.map((l) => l.map((): Hit[] => [])), onRing = rings.map((r) => r.map((): Hit[] => []))
  const doubtful = new Set<string>()
  ink.forEach((loop, i) => loop.forEach((s, j) => {
    const xs = s.p.map((q) => q[0]), ys = s.p.map((q) => q[1]), seen = new Set<string>()
    cells(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (k) => {
      for (const [r, n] of grid.get(k) ?? []) {
        const id = `${r},${n}`
        if (seen.has(id)) continue
        seen.add(id)
        const a = rings[r][n], b = rings[r][(n + 1) % rings[r].length], ab = sub(b, a), length = Math.hypot(...ab)
        const side = (q: Point) => cross(ab, sub(q, a)) / length
        const along = (q: Point) => (ab[0] * (q[0] - a[0]) + ab[1] * (q[1] - a[1])) / length
        // Un vértice del dibujo casi encima del lado, o al revés, no se puede decidir con seguridad.
        const u = along(s.p[0])
        if (Math.abs(side(s.p[0])) < CLEAR && u > -CLEAR && u < length + CLEAR) doubtful.add(id)
        crossings(s, side).forEach((t, c) => {
          const [from, , , to] = s.p
          const q: Point = s.line ? [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] : bezier(s.p, t), v = along(q)
          if (v < -CLEAR || v > length + CLEAR) return
          if (v < CLEAR || v > length - CLEAR || dist(q, s.p[0]) < CLEAR || dist(q, s.p[3]) < CLEAR) { doubtful.add(id); return }
          const enters = side(s.p[0]) < 0 === (c % 2 === 0)
          onInk[i][j].push({ t, q, enters })
          onRing[r][n].push({ t: v, q, enters: !enters })
        })
      }
    })
  }))
  for (const hits of [...onInk.flat(), ...onRing.flat()]) hits.sort((a, b) => a.t - b.t)
  // Dos cruces casi juntos dejarían un tramo diminuto.
  onRing.forEach((r, i) => r.forEach((hits, j) => {
    if (hits.some((hit, k) => k > 0 && dist(hit.q, hits[k - 1].q) < CLEAR)) doubtful.add(`${i},${j}`)
  }))
  return { onInk, onRing, doubtful }
}

/** Funde las uniones con las líneas. Si no lo consigue con seguridad, devuelve `undefined`. */
export function fuse(plate: Plate, joints: Loop[], height: number): Fused | undefined {
  const used = plate.raised.flatMap((r) => [r.outer, ...r.inner]), ink = used.map((i) => plate.loops[i])
  const rings = joints.map((l) => l.map((s): Point => [...s.p[0]]))
  let seed = 7
  const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2
  for (let attempt = 0; attempt < 40; attempt++) {
    const found = meetings(ink, rings)
    const doubtful = found.doubtful
    if (!doubtful.size) {
      // Al simplificar o mover un borde podría haber quedado cruzado con otro.
      const crossed = findCrossings(rings.map(polygon)).flat()
      for (const i of crossed) rings[i].forEach((_, j) => doubtful.add(`${i},${j}`))
    }
    if (!doubtful.size) {
      const done = assemble(plate, used, ink, rings, found, height)
      if (!(done instanceof Set)) return done
      for (const id of done) doubtful.add(id)
    }
    for (const id of doubtful) {
      const [i, j] = id.split(',').map(Number)
      for (const k of [j, (j + 1) % rings[i].length]) rings[i][k] = [rings[i][k][0] + jitter(), rings[i][k][1] + jitter()]
    }
  }
  return undefined
}

function assemble(plate: Plate, used: number[], ink: Loop[], rings: Point[][], { onInk, onRing }: ReturnType<typeof meetings>, height: number): Fused | Set<string> | undefined {
  const top = plate.base + plate.relief
  const pieces: Segment[] = []
  const add = (s: Segment) => pieces.push(s) - 1
  const inkFlat = ink.map((l) => flatten(l, 0.01))
  const within = (shape: Point[][], q: Point) => shape.filter((r) => contains(r, q)).length % 2 === 1
  let sound = true
  /** Parte un contorno por sus cruces y dice qué tramos quedan dentro de la otra forma. */
  const split = (loop: Loop, hits: Hit[][], other: Point[][]) => {
    const order = hits.flat()
    if (order.some((x, i) => x.enters === order[(i + 1) % order.length].enters && order.length > 1) || order.length === 1) sound = false
    let inside = order.length ? !order[0].enters : within(other, loop[0].p[0])
    return loop.flatMap((s, i) => {
      const end = loop[(i + 1) % loop.length].p[0], out: { piece: number; inside: boolean }[] = []
      const stops = [{ t: 0, q: s.p[0] }, ...hits[i], { t: 1, q: end }]
      for (let k = 1; k < stops.length; k++) {
        const a = stops[k - 1], b = stops[k]
        const p: Segment['p'] = s.line ? [a.q, a.q, b.q, b.q] : hits[i].length ? part(s.p, a.t, b.t) : [...s.p]
        p[0] = a.q
        p[3] = b.q
        out.push({ piece: add({ line: s.line, p }), inside })
        if (k < stops.length - 1) inside = hits[i][k - 1].enters
      }
      return out
    })
  }
  const lines = ink.map((l, i) => split(l, onInk[i], rings))
  /** Lado de la unión del que sale cada tramo. */
  const origin = new Map<number, string>()
  const sides = rings.map((r, i) => {
    const steps = split(polygon(r), onRing[i], inkFlat)
    let n = 0
    r.forEach((_, j) => onRing[i][j].concat(undefined as never).forEach(() => origin.set(steps[n++].piece, `${i},${j}`)))
    return steps
  }).flat().filter((s) => !s.inside).map((s) => s.piece)
  if (!sound) return undefined

  /** Encadena tramos hasta cerrar contornos. */
  const chain = (steps: Step[]): Step[][] | undefined => {
    const from = new Map<string, Step>()
    const ends = ({ piece, back }: Step) => { const { p } = pieces[piece]; return back ? [p[3], p[0]] : [p[0], p[3]] }
    for (const s of steps) {
      const k = key(ends(s)[0])
      if (from.has(k)) return undefined
      from.set(k, s)
    }
    const out: Step[][] = []
    while (from.size) {
      const ring: Step[] = [], start = from.keys().next().value!
      for (let k = start; ;) {
        const s = from.get(k)
        if (!s) return undefined
        from.delete(k)
        ring.push(s)
        k = key(ends(s)[1])
        if (k === start) break
      }
      out.push(ring)
    }
    return out
  }
  const outline = (ring: Step[], tolerance = 0.01) => ring.flatMap(({ piece, back }) => {
    const { line, p } = pieces[piece]
    return flatten([{ line, p: back ? [p[3], p[2], p[1], p[0]] : p }], tolerance)
  })
  const flat = lines.flat(), forward = (piece: number): Step => ({ piece, back: false })
  const low = chain([...flat.filter((s) => !s.inside).map((s) => forward(s.piece)), ...sides.map(forward)])
  const mid = chain([...flat.filter((s) => s.inside).map((s) => ({ piece: s.piece, back: true })), ...sides.map(forward)])
  const slivers = new Set<string>()
  /** Contornos en polígonos poco finos: si así no se cruzan, tampoco lo harán en ningún archivo. */
  const coarse = (rings: Step[][]) => {
    const owner: number[][] = []
    const polygons = rings.map((ring, r) => {
      owner.push([])
      return ring.flatMap((step, i) => {
        const points = outline([step], 0.02)
        points.forEach(() => owner[r].push(i))
        return points
      })
    })
    for (const pair of crossingSides(polygons)) for (const { loop, i } of pair) {
      // Se mueve el lado de unión más próximo a cada extremo del cruce.
      const ring = rings[loop], n = ring.length
      for (const way of [1, n - 1]) for (let k = 0, j = owner[loop][i]; k < Math.min(n, 20); k++, j = (j + way) % n) {
        const id = origin.get(ring[j].piece)
        if (id) { slivers.add(id); break }
      }
    }
  }
  if (!low || !mid) return undefined
  coarse(low)
  coarse(mid)
  for (const ring of [...low, ...mid]) {
    const points = outline(ring), length = points.reduce((sum, q, i) => sum + dist(q, points[(i + 1) % points.length]), 0)
    if ((2 * Math.abs(signedArea(points))) / length > SLIVER) continue
    for (const { piece } of ring) if (origin.has(piece)) slivers.add(origin.get(piece)!)
  }
  if (slivers.size) return slivers
  /** Agrupa cada borde exterior con sus huecos. */
  const regions = (list: Step[][]) => {
    const all = list.map((ring) => { const points = outline(ring); return { ring, points, area: signedArea(points) } })
    const outer = all.filter((r) => r.area > 0).sort((a, b) => a.area - b.area).map((r) => ({ ...r, rings: [r.ring] }))
    for (const hole of all.filter((r) => r.area <= 0)) {
      const home = outer.find((o) => o.area > -hole.area && contains(o.points, hole.points[0]))
      if (!home) return undefined
      home.rings.push(hole.ring)
    }
    return outer.map((o) => o.rings)
  }
  const under = regions(low), over = regions(mid)
  if (!under || !over) return undefined

  const at = new Map(used.map((id, i) => [id, i]))
  const caps = [
    ...under.map((r) => ({ z: 0, up: false, rings: r.map((ring) => [...ring].reverse().map((s) => ({ ...s, back: !s.back }))) })),
    ...over.map((r) => ({ z: height, up: true, rings: r })),
    ...plate.raised.map((r) => ({ z: top, up: true, rings: [r.outer, ...r.inner].map((id) => lines[at.get(id)!].map((s) => forward(s.piece))) })),
  ]
  // Las caras que comparten un borde son del mismo sólido.
  const group = pieces.map((_, i) => i)
  const root = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]]
    return i
  }
  for (const { rings } of caps) for (const s of rings.flat()) group[root(s.piece)] = root(rings[0][0].piece)
  const bodies = new Map<number, FusedBody>()
  const body = (piece: number) => {
    const id = root(piece)
    if (!bodies.has(id)) bodies.set(id, { walls: [], caps: [], ink: [] })
    return bodies.get(id)!
  }
  for (const c of caps) body(c.rings[0][0].piece).caps.push(c)
  for (const s of flat) body(s.piece).walls.push({ piece: s.piece, z0: s.inside ? height : 0, z1: top })
  for (const piece of sides) body(piece).walls.push({ piece, z0: 0, z1: height })
  lines.forEach((l, i) => body(l[0].piece).ink.push(used[i]))
  // Un retal de unión que no toca ninguna línea no sujeta nada.
  const kept = [...bodies.values()].filter((b) => b.ink.length)
  const shelf = kept.flatMap((b) => b.caps.filter((c) => c.up && c.z === height).flatMap((c) => c.rings))
  return { pieces, bodies: kept, height, area: shelf.reduce((sum, r) => sum + signedArea(outline(r)), 0) }
}

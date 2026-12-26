import { bezier, dist, flatten, signedArea, type Loop, type Point, type Segment } from './geometry.ts'

export interface Rect { x: number; y: number; width: number; height: number }

/** Lo que se retira el relieve de cada corte, para que su pared nunca coincida con la de la base. */
const CUT_INSET = 0.01
/** Ningún vértice puede quedar más cerca que esto de la línea de corte: daría aristas casi nulas. */
const CLEARANCE = 1e-4
/** Restos de relieve más pequeños que esto, en mm², se descartan. */
const MIN_AREA = 0.01
const MIN_EDGE = 5e-4

/** Tramo de una curva entre dos valores del parámetro. */
export function part(p: Segment['p'], t0: number, t1: number): Segment['p'] {
  const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const blossom = (a: number, b: number, c: number) => {
    const q = [mix(p[0], p[1], a), mix(p[1], p[2], a), mix(p[2], p[3], a)]
    return mix(mix(q[0], q[1], b), mix(q[1], q[2], b), c)
  }
  return [blossom(t0, t0, t0), blossom(t0, t0, t1), blossom(t0, t1, t1), blossom(t1, t1, t1)]
}

/** Valores del parámetro en los que un tramo cruza una recta, en orden. `side` da la distancia con signo a ella. */
export function crossings({ line, p }: Segment, side: (q: Point) => number): number[] {
  const [a, b, c, d] = p.map(side)
  if (Math.min(a, b, c, d) > 0 || Math.max(a, b, c, d) < 0) return []
  if (line) return a * d < 0 ? [a / (a - d)] : []
  // Entre los extremos de la curva cada cruce es único y se localiza por bisección.
  const A = d - 3 * c + 3 * b - a, B = 2 * (c - 2 * b + a), C = b - a
  const turns: number[] = []
  if (Math.abs(A) < 1e-12) {
    if (Math.abs(B) > 1e-12) turns.push(-C / B)
  } else {
    const q = B * B - 4 * A * C
    if (q > 0) turns.push((-B - Math.sqrt(q)) / (2 * A), (-B + Math.sqrt(q)) / (2 * A))
  }
  const stops = [0, ...turns.filter((t) => t > 0 && t < 1).sort((x, y) => x - y), 1]
  const f = (t: number) => side(bezier(p, t))
  const out: number[] = []
  for (let i = 1; i < stops.length; i++) {
    let lo = stops[i - 1], hi = stops[i]
    const start = f(lo)
    if (start * f(hi) >= 0) continue
    for (let n = 0; n < 60; n++) {
      const mid = (lo + hi) / 2
      if (f(mid) * start > 0) lo = mid
      else hi = mid
    }
    out.push((lo + hi) / 2)
  }
  return out
}

/** Conserva la parte de los contornos situada al lado `sign` de la línea. */
function clipHalf(loops: Loop[], axis: 0 | 1, sign: 1 | -1, near: number): Loop[] {
  const close = loops.flat().map((s) => s.p[0][axis]).filter((v) => Math.abs(v - near) < 0.1)
  const other = axis === 0 ? 1 : 0
  // Sentido en que se recorre el corte dejando el material a la izquierda.
  const along = (q: Point) => (axis === 0 ? -sign : sign) * q[other]

  for (let attempt = 0; attempt < 200; attempt++) {
    const at = near + sign * attempt * 2.3 * CLEARANCE
    if (close.some((v) => Math.abs(v - at) < CLEARANCE)) continue
    const kept: Loop[] = []
    const runs: Loop[] = []
    for (const loop of loops) {
      const parts: { s: Segment; inside: boolean }[] = []
      for (const s of loop) {
        const ts = [0, ...crossings(s, (q) => q[axis] - at), 1]
        for (let i = 1; i < ts.length; i++) {
          const p = ts.length === 2 ? s.p : part(s.p, ts[i - 1], ts[i])
          if (i > 1) p[0] = snap(p[0], axis, at)
          if (i < ts.length - 1) p[3] = snap(p[3], axis, at)
          const mid = s.line ? (p[0][axis] + p[3][axis]) / 2 : bezier(p, 0.5)[axis]
          parts.push({ s: { line: s.line, p }, inside: sign * (mid - at) > 0 })
        }
      }
      const first = parts.findIndex((q, i) => q.inside && !parts[(i || parts.length) - 1].inside)
      if (first < 0) {
        if (parts[0].inside) kept.push(loop)
        continue
      }
      for (let i = 0; i < parts.length; i++) {
        const j = (first + i) % parts.length
        if (!parts[j].inside) continue
        if (!parts[(j || parts.length) - 1].inside) runs.push([])
        runs[runs.length - 1].push(parts[j].s)
      }
    }
    const joined = join(runs, along)
    if (joined) return [...kept, ...joined]
  }
  throw new Error('No se ha podido cortar el relieve')
}

const snap = (q: Point, axis: 0 | 1, at: number): Point => (axis === 0 ? [at, q[1]] : [q[0], at])

/** Une los trozos por la línea de corte: cada salida enlaza con la siguiente entrada. */
function join(runs: Loop[], along: (q: Point) => number): Loop[] | undefined {
  const ends = runs.flatMap((r, run) => [
    { run, exit: false, s: along(r[0].p[0]) }, { run, exit: true, s: along(r[r.length - 1].p[3]) },
  ]).sort((a, b) => a.s - b.s)
  const next = new Map<number, number>()
  for (let i = 0; i < ends.length; i += 2) {
    if (!ends[i].exit || ends[i + 1].exit) return undefined
    next.set(ends[i].run, ends[i + 1].run)
  }
  const out: Loop[] = []
  while (next.size) {
    const start = next.keys().next().value!
    const loop: Loop = []
    for (let run = start; next.has(run);) {
      const to = next.get(run)!
      next.delete(run)
      const a = runs[run][runs[run].length - 1].p[3], b = runs[to][0].p[0]
      loop.push(...runs[run], { line: true, p: [a, a, b, b] })
      run = to
    }
    out.push(loop)
  }
  return out
}

/** Quita aristas diminutas uniendo sus extremos. */
function tidy(loop: Loop): Loop {
  const out = loop.map((s) => ({ line: s.line, p: [...s.p] as Segment['p'] }))
  for (let i = 0; i < out.length && out.length > 2;) {
    const s = out[i]
    if (dist(s.p[0], s.p[3]) >= MIN_EDGE || !s.line) { i++; continue }
    out[(i + 1) % out.length].p[0] = out[(i || out.length) - 1].p[3]
    out.splice(i, 1)
  }
  return out
}

/**
 * Recorta los contornos a una pieza y los devuelve con el origen en su esquina inferior izquierda.
 * Los lados que coinciden con el canto de la matriz no se tocan, salvo con `every`.
 */
export function clipLoops(loops: Loop[], r: Rect, plate: { width: number; height: number }, inset = CUT_INSET, every = false): Loop[] {
  const sides: [0 | 1, 1 | -1, number, boolean][] = [
    [0, 1, r.x, every || r.x > 1e-9], [0, -1, r.x + r.width, r.x + r.width < plate.width - 1e-9],
    [1, 1, r.y, every || r.y > 1e-9], [1, -1, r.y + r.height, r.y + r.height < plate.height - 1e-9],
  ]
  let kept = loops
  for (const [axis, sign, edge, cut] of sides) {
    if (!cut) continue
    kept = clipHalf(kept, axis, sign, edge + sign * inset)
  }
  return kept.map(tidy)
    .filter((l) => Math.abs(signedArea(flatten(l, 0.01))) > MIN_AREA)
    .map((loop) => loop.map((s) => ({ line: s.line, p: s.p.map((q) => [q[0] - r.x, q[1] - r.y]) as Segment['p'] })))
}

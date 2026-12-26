import { add, bezier, cross, dist, dot, scale, sub, unit, type Loop, type Point, type Segment } from './geometry.ts'

// Ajuste de curvas de Bézier por mínimos cuadrados (método de Schneider, 1990).

const line = (a: Point, b: Point): Segment => ({
  line: true,
  p: [a, add(a, scale(sub(b, a), 1 / 3)), add(a, scale(sub(b, a), 2 / 3)), b],
})

function isStraight(pts: Point[], tolerance: number): boolean {
  const a = pts[0], b = pts[pts.length - 1]
  if (dist(a, b) < 1e-9) return false
  const d = unit(sub(b, a))
  return pts.every((q) => Math.abs(cross(d, sub(q, a))) <= tolerance)
}

function solve(pts: Point[], u: number[], t1: Point, t2: Point): Segment['p'] {
  const a = pts[0], b = pts[pts.length - 1]
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0
  for (let i = 0; i < pts.length; i++) {
    const t = u[i], v = 1 - t
    const b0 = v * v * v, b1 = 3 * v * v * t, b2 = 3 * v * t * t, b3 = t * t * t
    const q1 = scale(t1, b1), q2 = scale(t2, b2)
    const r = sub(pts[i], add(scale(a, b0 + b1), scale(b, b2 + b3)))
    c00 += dot(q1, q1); c01 += dot(q1, q2); c11 += dot(q2, q2)
    x0 += dot(q1, r); x1 += dot(q2, r)
  }
  const det = c00 * c11 - c01 * c01
  const chord = dist(a, b)
  let k1 = det ? (x0 * c11 - x1 * c01) / det : 0
  let k2 = det ? (c00 * x1 - c01 * x0) / det : 0
  // Tiradores negativos o enormes producen bucles: se usa el valor seguro.
  const bad = (k: number) => !(k > chord * 1e-3 && k < chord * 3)
  if (bad(k1) || bad(k2)) k1 = k2 = chord / 3
  return [a, add(a, scale(t1, k1)), add(b, scale(t2, k2)), b]
}

function reparam(p: Segment['p'], q: Point, t: number): number {
  const d1 = [0, 1, 2].map((i) => scale(sub(p[i + 1], p[i]), 3))
  const d2 = [0, 1].map((i) => scale(sub(d1[i + 1], d1[i]), 2))
  const v = 1 - t
  const at = sub(bezier(p, t), q)
  const a = add(add(scale(d1[0], v * v), scale(d1[1], 2 * v * t)), scale(d1[2], t * t))
  const b = add(scale(d2[0], v), scale(d2[1], t))
  const den = dot(a, a) + dot(at, b)
  return den ? Math.min(1, Math.max(0, t - dot(at, a) / den)) : t
}

function fitOpen(pts: Point[], t1: Point, t2: Point, tolerance: number, out: Segment[]): void {
  const n = pts.length
  if (n === 2 || isStraight(pts, tolerance * 0.5)) {
    out.push(line(pts[0], pts[n - 1]))
    return
  }
  let u = [0]
  for (let i = 1; i < n; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]))
  u = u.map((v) => v / u[n - 1])
  let worst = 0, at = n >> 1
  for (let pass = 0; pass < 5; pass++) {
    const p = solve(pts, u, t1, t2)
    worst = 0
    for (let i = 1; i < n - 1; i++) {
      const e = dist(bezier(p, u[i]), pts[i])
      if (e > worst) { worst = e; at = i }
    }
    if (worst <= tolerance) {
      out.push({ line: false, p })
      return
    }
    if (worst > tolerance * 6) break
    u = u.map((t, i) => reparam(p, pts[i], t))
  }
  // Una ventana amplia y simétrica evita que el ruido del píxel desvíe la tangente.
  const reach = Math.max(1, Math.min(8, at, n - 1 - at, n >> 3))
  const from = at - reach, to = at + reach
  const mid = unit(sub(pts[from], pts[to]))
  fitOpen(pts.slice(0, at + 1), t1, mid, tolerance, out)
  fitOpen(pts.slice(at), scale(mid, -1), t2, tolerance, out)
}

/** Índices donde el contorno gira bruscamente en un tramo corto. */
function corners(pts: Point[], reach: number, minAngle: number): number[] {
  const n = pts.length
  const turn = pts.map((q, i) => {
    let a = i, b = i, la = 0, lb = 0
    for (let k = 0; la < reach && k < n / 3; k++) { const m = (a + n - 1) % n; la += dist(pts[a], pts[m]); a = m }
    for (let k = 0; lb < reach && k < n / 3; k++) { const m = (b + 1) % n; lb += dist(pts[b], pts[m]); b = m }
    const d1 = sub(q, pts[a]), d2 = sub(pts[b], q)
    return Math.abs(Math.atan2(cross(d1, d2), dot(d1, d2)))
  })
  const found: number[] = []
  for (let i = 0; i < n; i++) {
    if (turn[i] < minAngle) continue
    let peak = true
    for (let k = 1; k <= 3 && peak; k++) {
      if (turn[(i + k) % n] > turn[i] || turn[(i + n - k) % n] >= turn[i]) peak = false
    }
    if (peak) found.push(i)
  }
  return found
}

/** Ajusta un polígono cerrado (sin punto final repetido) a rectas y curvas. */
export function fitClosed(pts: Point[], tolerance: number): Loop {
  const n = pts.length
  const found = corners(pts, 2.5, (50 * Math.PI) / 180)
  const sharp = new Set(found)
  let cuts = found
  if (cuts.length < 2) {
    const start = cuts[0] ?? 0
    cuts = [start, (start + (n >> 1)) % n].sort((a, b) => a - b)
  }
  const tangent = (i: number, dir: 1 | -1): Point => {
    const w = Math.max(1, Math.min(sharp.has(i) ? 3 : 8, n >> 3))
    const ahead = pts[(i + dir * w + n * 2) % n]
    if (sharp.has(i)) return unit(sub(ahead, pts[i]))
    return unit(sub(ahead, pts[(i - dir * w + n * 2) % n]))
  }
  const out: Loop = []
  cuts.forEach((from, k) => {
    const to = cuts[(k + 1) % cuts.length]
    const part: Point[] = []
    for (let i = from; ; i = (i + 1) % n) {
      part.push(pts[i])
      if (i === to && part.length > 1) break
    }
    fitOpen(part, tangent(from, 1), tangent(to, -1), tolerance, out)
  })
  return out
}

/** Contorno original, punto a punto y sin curvas. Nunca se cruza con otros. */
export const polygon = (pts: Point[]): Loop => pts.map((q, i) => line(q, pts[(i + 1) % pts.length]))

/** Une rectas consecutivas alineadas y convierte en rectas las curvas que han quedado planas. */
export function mergeLines(loop: Loop): Loop {
  const flat = (a: Point, b: Point, q: Point) => {
    const l = dist(a, b)
    return l > 1e-9 && Math.abs(cross(sub(b, a), sub(q, a))) / l < 1e-4
  }
  const out: Loop = []
  for (const s of loop) {
    const [a, b, c, d] = s.p
    const isLine = s.line || (flat(a, d, b) && flat(a, d, c))
    const last = out[out.length - 1]
    if (dist(a, d) < 1e-6 && isLine) continue
    if (isLine && last?.line && flat(last.p[0], d, a) && dot(sub(a, last.p[0]), sub(d, a)) > 0) {
      out[out.length - 1] = line(last.p[0], d)
    } else out.push(isLine ? line(a, d) : s)
  }
  const first = out[0], last = out[out.length - 1]
  if (out.length > 3 && first.line && last.line && flat(last.p[0], first.p[3], first.p[0])
    && dot(sub(first.p[0], last.p[0]), sub(first.p[3], first.p[0])) > 0) {
    out[0] = line(last.p[0], first.p[3])
    out.pop()
  }
  return out
}

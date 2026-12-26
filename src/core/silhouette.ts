import { clipLoops } from './clip.ts'
import { contains, flatten, signedArea, type Loop, type Point, type Segment } from './geometry.ts'
import type { Size } from './settings.ts'
import { trace } from './trace.ts'

/** Celdas del lado mayor y tamaño mínimo de celda, en milímetros. */
const CELLS = 1200, MIN_CELL = 0.15
/** Los huecos de la base más pequeños que esto, en mm², se rellenan: ahorran poco y la debilitan. */
const MIN_HOLE = 25
/** Radio con el que se redondean los rincones, en mm: las ranuras de menos del doble se rellenan. */
export const ROUNDING = 1
/** Lo que se separa la base del canto y de los cortes: menos que el relieve, para que sus paredes no coincidan. */
export const BASE_INSET = 0.005

/** Contorno de la base que rodea el dibujo a una distancia `margin`, sin salirse de la matriz. */
export function silhouette(ink: Loop[], size: Size, margin: number): Loop[] {
  if (!ink.length) return []
  const cell = Math.max(MIN_CELL, Math.max(size.width, size.height) / CELLS)
  const reach = Math.max(margin, 2 * cell), rounding = Math.max(ROUNDING, 3 * cell), pad = reach + rounding + 3 * cell
  const w = Math.ceil((size.width + 2 * pad) / cell), h = Math.ceil((size.height + 2 * pad) / cell)
  const data = grow(raster(ink, w, h, cell, pad, new Uint8Array(w * h)), w, h, reach / cell, rounding / cell)
  const loops = trace({ width: w, height: h, data }, { threshold: 128, blur: 0, tolerance: 0.5, minArea: 1, widthMm: w * cell, mirror: false })
    .map((l) => l.map((s) => ({ line: s.line, p: s.p.map(([x, y]) => [x - pad, y - pad]) as Segment['p'] })))
  const shapes = loops.map((loop) => ({ loop, points: flatten(loop, 0.05) })).map((l) => ({ ...l, area: signedArea(l.points) }))
  const kept = shapes.filter((l) => l.area > 0 || l.area < -MIN_HOLE
    || shapes.some((o) => o.area > 0 && o.area < -l.area && contains(l.points, o.points[0]))).map((l) => l.loop)
  // Se recorta como si la matriz fuese una pieza de una hoja mayor.
  const all = { x: 0, y: 0, ...size }
  return clipLoops(kept, all, { width: Infinity, height: Infinity }, BASE_INSET, true)
}

/**
 * Amplía una forma `reach` celdas y devuelve una imagen para trazarla: oscuro donde hay material.
 * Se amplía `rounding` de más y se vuelve a reducir: así se cierran las ranuras finas.
 */
export function grow(mask: Uint8Array, w: number, h: number, reach: number, rounding: number): Float64Array {
  const far = distances(mask, w, h), grown = reach + rounding
  const back = distances(Uint8Array.from(far, (d) => (d > grown * grown ? 1 : 0)), w, h)
  // Media celda compensa medir entre centros.
  return back.map((d) => Math.min(255, Math.max(0, 128 + (rounding + 0.5 - Math.sqrt(d)) * 20)))
}

/** Marca con `value` las celdas que toca el dibujo. La fila 0 es la de arriba. */
export function raster<T extends Uint8Array | Int32Array>(loops: Loop[], w: number, h: number, cell: number, pad: number, out: T, value = 1): T {
  const rows = new Map<number, number[]>()
  const at = ([x, y]: Point): Point => [(x + pad) / cell, h - (y + pad) / cell]
  for (const loop of loops) {
    const pts = flatten(loop, 0.05).map(at)
    pts.forEach(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % pts.length]
      // El borde se marca aparte: un trazo más fino que una celda no se pierde.
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) || 1
      for (let k = 0; k < n; k++) {
        const x = Math.floor(ax + ((bx - ax) * k) / n), y = Math.floor(ay + ((by - ay) * k) / n)
        if (x >= 0 && x < w && y >= 0 && y < h) out[y * w + x] = value
      }
      const y0 = Math.min(ay, by), y1 = Math.max(ay, by)
      for (let r = Math.max(0, Math.ceil(y0 - 0.5)); r < h && r + 0.5 < y1; r++) {
        const x = ax + ((r + 0.5 - ay) / (by - ay)) * (bx - ax), row = rows.get(r)
        if (row) row.push(x)
        else rows.set(r, [x])
      }
    })
  }
  rows.forEach((xs, r) => {
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.max(0, Math.ceil(xs[i] - 0.5)); x < w && x + 0.5 < xs[i + 1]; x++) out[r * w + x] = value
    }
  })
  return out
}

/**
 * Distancia al cuadrado, en celdas, de cada celda a la marcada más cercana (Felzenszwalb y Huttenlocher).
 * Con `labels`, además escribe en cada celda la etiqueta de esa celda marcada.
 */
export function distances(mask: ArrayLike<number>, w: number, h: number, labels?: Int32Array): Float64Array {
  const FAR = 1e12
  const out = Float64Array.from(mask, (m: number) => (m ? 0 : FAR))
  const n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), names = new Int32Array(n)
  const pass = (start: number, step: number, length: number) => {
    for (let i = 0; i < length; i++) {
      f[i] = out[start + i * step]
      if (labels) names[i] = labels[start + i * step]
    }
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < length; q++) {
      let s = 0
      for (;; k--) {
        s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]))
        if (s > z[k] || k === 0) break
      }
      if (s <= z[k]) { v[0] = q; continue }
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    for (let q = 0, i = 0; q < length; q++) {
      while (z[i + 1] < q) i++
      out[start + q * step] = (q - v[i]) ** 2 + f[v[i]]
      if (labels) labels[start + q * step] = names[v[i]]
    }
  }
  for (let x = 0; x < w; x++) pass(x, w, h)
  for (let y = 0; y < h; y++) pass(y * w, 1, w)
  return out
}

import { contours } from 'd3-contour'
import { findCrossings } from './check.ts'
import { fitClosed, mergeLines, polygon } from './fit.ts'
import { dist, flatten, signedArea, type Loop, type Point } from './geometry.ts'

export interface GrayImage {
  width: number
  height: number
  /** 0 = negro, 255 = blanco. */
  data: ArrayLike<number>
}

/** Un borde de píxeles sin suavizar oscila ±0,5 px: con menos tolerancia se copian los escalones. */
export const DEFAULT_FIT = { blur: 1, tolerance: 0.5 }

export interface TraceOptions {
  /** De 0 a 255: lo más oscuro que este valor entinta. */
  threshold: number
  /** Suavizado previo, en píxeles. */
  blur: number
  /** Separación máxima entre la curva y el contorno original, en píxeles. */
  tolerance: number
  /** Las manchas con menos superficie que esta, en píxeles, se descartan. */
  minArea: number
  /** Ancho final de la matriz en milímetros. */
  widthMm: number
  mirror: boolean
}

export function gaussian(img: GrayImage, sigma: number): Float64Array {
  const { width: w, height: h } = img
  let src = Float64Array.from(img.data)
  if (sigma <= 0) return src
  const r = Math.ceil(sigma * 3)
  const kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)))
  const total = kernel.reduce((a, b) => a + b)
  for (const [count, length, step, stride] of [[h, w, 1, w], [w, h, w, 1]]) {
    const dst = new Float64Array(src.length)
    for (let k = 0; k < count; k++) {
      for (let i = 0; i < length; i++) {
        let s = 0
        for (let j = -r; j <= r; j++) {
          s += kernel[j + r] * src[k * stride + Math.min(length - 1, Math.max(0, i + j)) * step]
        }
        dst[k * stride + i * step] = s / total
      }
    }
    src = dst
  }
  return src
}

/** Distancia que separa el dibujo del canto, para que ambas paredes nunca coincidan. */
export const EDGE_INSET = 0.01

/** Traza las zonas oscuras y devuelve contornos en milímetros, con el origen abajo a la izquierda. */
export function trace(img: GrayImage, o: TraceOptions): Loop[] {
  const { width: w, height: h } = img
  const k = o.widthMm / w
  const heightMm = h * k
  const field = gaussian(img, o.blur)
  // El desfase evita que un píxel valga justo el umbral, lo que crearía contornos que se tocan.
  for (let i = 0; i < field.length; i++) field[i] = 255 - field[i]
  const level = 255 - o.threshold + 0.0137
  const shape = contours().size([w, h]).smooth(true).contour(field as unknown as number[], level)
  // Cada contorno se separa del canto una distancia algo distinta: si varios quedan
  // alineados exactamente, el triangulador omite vértices y el STL no cierra.
  const inset = (id: number) => EDGE_INSET + (id % 1000) * 1e-5
  const toMm = (id: number) => ([x, y]: Point): Point => {
    const e = inset(id)
    return [
      Math.min(o.widthMm - e, Math.max(e, (o.mirror ? w - x : x) * k)),
      Math.min(heightMm - e, Math.max(e, (h - y) * k)),
    ]
  }

  const loops: Loop[] = [], sources: Point[][] = []
  const build = (id: number, pts: Point[], tolerance: number) => mergeLines(
    (tolerance > 0 ? fitClosed(pts, tolerance) : polygon(pts)).map((s) => ({ ...s, p: s.p.map(toMm(id)) as typeof s.p })),
  )
  for (const polygon of shape.coordinates) {
    polygon.forEach((ring, index) => {
      let pts = (ring as Point[]).slice(0, -1).filter((q, i, all) => i === 0 || dist(q, all[i - 1]) > 1e-6)
      if (pts.length < 4 || Math.abs(signedArea(pts)) < o.minArea) return
      const isHole = index > 0
      const area = signedArea(pts.map(toMm(loops.length)))
      if (area > 0 === isHole) pts = pts.reverse()
      const loop = build(loops.length, pts, o.tolerance)
      const flat = flatten(loop, 0.01)
      if (flat.length < 3 || signedArea(flat) > 0 === isHole) return
      loops.push(loop)
      sources.push(pts)
    })
  }
  // Dos curvas muy próximas pueden cruzarse al suavizarlas: solo esas se repiten con más fidelidad.
  for (const factor of [0.5, 0.2, 0]) {
    const affected = new Set(findCrossings(loops).flat())
    if (!affected.size) break
    for (const i of affected) loops[i] = build(i, sources[i], o.tolerance * factor)
  }
  return loops
}

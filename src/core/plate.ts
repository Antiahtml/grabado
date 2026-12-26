import { contains, flatten, signedArea, type Loop, type Point } from './geometry.ts'

export interface PlateSize { width: number; height: number; base: number; relief: number }

/** Zona plana: un borde exterior y los huecos que contiene. Índices sobre `loops`; -1 es el canto de la matriz. */
export interface Region { outer: number; inner: number[] }

/** Agujero redondo en un canto para un pasador. `at` se mide desde la izquierda o desde abajo. */
export interface Socket { side: 'bottom' | 'right' | 'top' | 'left'; at: number; z: number; radius: number; depth: number }

export interface Plate extends PlateSize {
  loops: Loop[]
  /** Zonas que entintan, a la altura base + relieve. */
  raised: Region[]
  /** Zonas que no entintan, a la altura de la base. */
  floor: Region[]
  sockets?: Socket[]
  /** Rótulo hundido en el reverso: polígonos en sentido horario, separados entre sí. */
  engraving?: { depth: number; shapes: Point[][] }
}

/** Cantos en sentido antihorario, con sus agujeros medidos en el sentido de avance. */
export function plateSides({ width: w, height: h, sockets = [] }: Plate) {
  const corners: Point[] = [[0, 0], [w, 0], [w, h], [0, h]]
  return (['bottom', 'right', 'top', 'left'] as const).map((side, i) => {
    const a = corners[i], b = corners[(i + 1) % 4], length = i % 2 ? h : w
    const dir: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    return {
      a, b, length, dir,
      holes: sockets.filter((s) => s.side === side).map((s) => ({ ...s, at: i < 2 ? s.at : length - s.at })),
    }
  })
}

/** Relaciona cada contorno con el que lo contiene para saber qué zonas son relieve y cuáles fondo. */
export function buildPlate(loops: Loop[], size: PlateSize): Plate {
  const info = loops.map((loop, id) => {
    const points = flatten(loop, 0.02)
    const area = signedArea(points)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of points) {
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    return { id, points, solid: area > 0, area: Math.abs(area), x0, y0, x1, y1 }
  })
  const bySize = [...info].sort((a, b) => a.area - b.area)
  const regions = new Map<number, Region>([[-1, { outer: -1, inner: [] }]])
  for (const l of info) regions.set(l.id, { outer: l.id, inner: [] })
  const orphans = new Set<number>()
  bySize.forEach((l, i) => {
    const q: Point = l.points[0]
    let parent = -1
    for (let j = i + 1; j < bySize.length; j++) {
      const c = bySize[j]
      if (c.solid === l.solid || c.x0 > l.x0 || c.y0 > l.y0 || c.x1 < l.x1 || c.y1 < l.y1) continue
      if (contains(c.points, q)) { parent = c.id; break }
    }
    // Un hueco sin mancha alrededor solo aparece si esa mancha se descartó: se ignora.
    if (parent === -1 && !l.solid) orphans.add(l.id)
    else regions.get(parent)!.inner.push(l.id)
  })
  const raised: Region[] = [], floor: Region[] = [regions.get(-1)!]
  for (const l of info) {
    if (orphans.has(l.id)) continue
    ;(l.solid ? raised : floor).push(regions.get(l.id)!)
  }
  return { ...size, loops, raised, floor }
}

export const usedLoops = (plate: Plate): number[] =>
  [...plate.raised, ...plate.floor].map((r) => r.outer).filter((i) => i >= 0)

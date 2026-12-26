import type { Fused } from './joints.ts'
import { contains, flatten, signedArea, type Loop, type Point } from './geometry.ts'

export interface PlateSize { width: number; height: number; base: number; relief: number }

/**
 * Zona plana: un borde exterior y los huecos que contiene. Los índices desde 0 son contornos del
 * dibujo (`loops`); los negativos, contornos de la base (`edges`): -1 es el primero, -2 el segundo…
 */
export interface Region { outer: number; inner: number[] }

/** Sólido independiente. `ground` es la cara inferior de su base; sin base, son las de `raised`. */
export interface Body { ground?: Region; raised: Region[]; floor: Region[] }

/** Agujero redondo en un canto para un pasador. `at` se mide desde la izquierda o desde abajo. */
export interface Socket { side: 'bottom' | 'right' | 'top' | 'left'; at: number; z: number; radius: number; depth: number }

export interface Plate extends PlateSize {
  loops: Loop[]
  /** Contornos de la base: el rectángulo, la silueta recortada o ninguno. */
  edges: Loop[]
  bodies: Body[]
  /** Sin base, pero con uniones entre los trozos sueltos: sustituye a `bodies` al generar los archivos. */
  fused?: Fused
  /** Los archivos salen con la cara que entinta contra la cama. */
  faceDown?: boolean
  /** Zonas que entintan, a la altura base + relieve. */
  raised: Region[]
  /** Zonas que no entintan, a la altura de la base. */
  floor: Region[]
  sockets?: Socket[]
  /** Rótulo hundido en el reverso: polígonos en sentido horario, separados entre sí. */
  engraving?: { depth: number; shapes: Point[][] }
}

export const curve = (plate: Plate, i: number): Loop => (i < 0 ? plate.edges[-1 - i] : plate.loops[i])

/** Tramos de un contorno de la base, con los agujeros que tiene cada uno medidos en el sentido de avance. */
export function edgeWalls({ width: w, height: h, sockets = [] }: Plate, loop: Loop) {
  const near = (v: number, to: number) => Math.abs(v - to) < 0.05
  return loop.map(({ line, p: [a, , , b] }) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const dir: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    const [dx, dy] = dir
    const side = !line ? undefined
      : dx > 1 - 1e-9 && near(a[1], 0) ? 'bottom' : dy > 1 - 1e-9 && near(a[0], w) ? 'right'
      : dx < 1e-9 - 1 && near(a[1], h) ? 'top' : dy < 1e-9 - 1 && near(a[0], 0) ? 'left' : undefined
    const holes = sockets.filter((s) => s.side === side)
      .map((s) => ({ ...s, at: dx * (s.at - a[0]) + dy * (s.at - a[1]) }))
      .filter((s) => s.at > s.radius && s.at < length - s.radius)
    return { a, b, length, dir, holes }
  })
}

const rectangle = (w: number, h: number): Loop => {
  const c: Point[] = [[0, 0], [w, 0], [w, h], [0, h]]
  return c.map((a, i) => ({ line: true, p: [a, a, c[(i + 1) % 4], c[(i + 1) % 4]] }))
}

/**
 * Relaciona cada contorno con el que lo contiene para saber qué zonas son relieve y cuáles fondo.
 * `edges` son los contornos de la base; con una lista vacía, el dibujo se levanta solo, sin base.
 */
export function buildPlate(loops: Loop[], size: PlateSize, edges?: Loop[]): Plate {
  const base = edges ?? [rectangle(size.width, size.height)]
  const describe = (loop: Loop, id: number) => {
    const points = flatten(loop, 0.02)
    const area = signedArea(points)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of points) {
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    const kind: Kind = id < 0 ? (area > 0 ? 'edge' : 'gap') : area > 0 ? 'ink' : 'void'
    return { id, points, kind, area: Math.abs(area), x0, y0, x1, y1 }
  }
  const info = [...loops.map(describe), ...base.map((l, i) => describe(l, -1 - i))]
  const bySize = [...info].sort((a, b) => a.area - b.area)
  const regions = new Map<number, Region>(info.map((l) => [l.id, { outer: l.id, inner: [] }]))
  const parents = new Map<number, number | undefined>()
  bySize.forEach((l, i) => {
    const q: Point = l.points[0]
    let parent: number | undefined
    for (let j = i + 1; j < bySize.length; j++) {
      const c = bySize[j]
      if (!INSIDE[l.kind].includes(c.kind) || c.x0 > l.x0 || c.y0 > l.y0 || c.x1 < l.x1 || c.y1 < l.y1) continue
      if (contains(c.points, q)) { parent = c.id; break }
    }
    // Dentro del rectángulo completo está todo, aunque un punto caiga justo en su borde.
    if (parent === undefined && !edges && l.kind === 'ink') parent = -1
    parents.set(l.id, parent)
  })
  const kinds = new Map(info.map((l) => [l.id, l.kind]))
  /** Sólido al que pertenece un contorno; ninguno si está suelto por error, como un hueco sin mancha. */
  const owner = (id: number): number | undefined => {
    const kind = kinds.get(id)!, parent = parents.get(id)
    if (kind === 'edge' || (kind === 'ink' && !base.length)) return id
    return parent === undefined ? undefined : owner(parent)
  }
  const bodies = new Map<number, Body>()
  const raised: Region[] = [], floor: Region[] = []
  for (const l of [...info].reverse()) {
    const id = owner(l.id)
    if (id === undefined) continue
    let body = bodies.get(id)
    if (!body) bodies.set(id, (body = { raised: [], floor: [] }))
    const region = regions.get(l.id)!, parent = parents.get(l.id)
    if (l.kind === 'edge') body.ground = { outer: l.id, inner: info.filter((g) => g.kind === 'gap' && owner(g.id) === id).map((g) => g.id) }
    else if (parent !== undefined && (l.kind !== 'ink' || base.length)) regions.get(parent)!.inner.push(l.id)
    if (l.kind === 'ink') { raised.push(region); body.raised.push(region) }
    if (l.kind === 'edge' || (l.kind === 'void' && base.length)) { floor.push(region); body.floor.push(region) }
  }
  return { ...size, loops, edges: base, bodies: [...bodies.values()], raised, floor }
}

type Kind = 'ink' | 'void' | 'edge' | 'gap'
/** Qué puede rodear directamente a cada clase de contorno. */
const INSIDE: Record<Kind, Kind[]> = { ink: ['void', 'edge'], void: ['ink'], edge: ['gap'], gap: ['void', 'edge'] }

export const usedLoops = (plate: Plate): number[] =>
  plate.raised.flatMap((r) => [r.outer, ...r.inner])

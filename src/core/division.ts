import { clipLoops, type Rect } from './clip.ts'
import { contains, flatten, signedArea, type Loop, type Point } from './geometry.ts'
import { fuse } from './joints.ts'
import { reverseMarks } from './marks.ts'
import { BASE_INSET } from './silhouette.ts'
import { buildPlate, usedLoops, type Plate, type Socket } from './plate.ts'
import { jointHeight, type Settings, type Size } from './settings.ts'

export interface PieceLayout extends Rect {
  /** Fila (letra) y columna (número), empezando arriba a la izquierda. */
  code: string
  row: number
  col: number
  fits: boolean
  /** Solo cabe en la cama girada 90°. */
  turned: boolean
  sockets: Socket[]
  /** Contorno de la base recortada dentro de la pieza. */
  edges?: Loop[]
}

/** Junta entre dos piezas vecinas, para dibujar sus pasadores. */
export interface Pin { x: number; y: number; vertical: boolean }

export interface Division {
  /** Posición de los cortes en milímetros, sin contar los bordes. */
  cutsX: number[]
  cutsY: number[]
  pieces: PieceLayout[]
  pins: Pin[]
  /** Profundidad de cada agujero; 0 si no hay pasadores. */
  depth: number
  /** Los pasadores están activados pero no caben en la base o en las piezas. */
  pinsImpossible: boolean
}

/** Filamento de 1,75 mm, usado como pasador. */
export const PIN = 1.75
const DEPTH = 8, MIN_DEPTH = 4
/** Pared mínima por encima y por debajo del agujero: imprescindible y recomendable. */
const THIN_WALL = 0.3, GOOD_WALL = 0.8
const PIN_SPACING = 80
const ENGRAVING = 0.4
/** Separación mínima entre cortes, en milímetros. */
export const MIN_PIECE = 20

export const pinHole = (s: Settings) => PIN + s.pinClearance
export const thinForPins = (s: Settings) => s.base < pinHole(s) + 2 * GOOD_WALL
/** El pasador se corta un poco más corto que los dos agujeros juntos. */
export const pinLength = (depth: number) => Math.floor(2 * depth - 1)

const usable = (s: Settings) => ({ width: s.bedWidth - 2 * s.bedMargin, depth: s.bedDepth - 2 * s.bedMargin })

/** Cuánto se puede ampliar la matriz para que ocupe toda la zona útil sin dividirse. */
export function bedScale(size: Size, s: Settings): number {
  const bed = usable(s)
  const scale = (w: number, h: number) => Math.min(bed.width / w, bed.depth / h)
  return Math.max(scale(size.width, size.height), s.allowTurn ? scale(size.height, size.width) : 0)
}

/** Menor cuadrícula regular cuyas piezas caben en la cama. */
export function gridCount(size: Size, s: Settings): { cols: number; rows: number } {
  const bed = usable(s)
  const count = (w: number, d: number) => ({
    cols: Math.max(1, Math.ceil(size.width / w - 1e-6)), rows: Math.max(1, Math.ceil(size.height / d - 1e-6)),
  })
  const straight = count(bed.width, bed.depth)
  if (!s.allowTurn) return straight
  const turned = count(bed.depth, bed.width)
  return turned.cols * turned.rows < straight.cols * straight.rows ? turned : straight
}

const even = (n: number) => Array.from({ length: n - 1 }, (_, i) => (i + 1) / n)

/** Cortes de la cuadrícula, en fracciones del tamaño de la matriz. */
export function gridCuts(size: Size, s: Settings) {
  const { cols, rows } = gridCount(size, s)
  return { cutsX: even(cols), cutsY: even(rows) }
}

/** Los cortes que se ven ahora, listos para seguir a mano: los de la cuadrícula o los que ya se habían puesto. */
export const manualCuts = (size: Size, s: Settings) =>
  s.cutMode === 'grid' ? gridCuts(size, s) : { cutsX: s.cutsX, cutsY: s.cutsY }

/** A, B… Z, AA, AB… */
export function rowName(row: number): string {
  let name = ''
  for (let n = row + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

/** Lados de unos contornos y prueba de si un rectángulo está entero dentro de ellos. */
function area(loops: Loop[]) {
  const rings = loops.map((l) => flatten(l, 0.05))
  const sides = rings.flatMap((r) => r.map((a, i): [Point, Point] => [a, r[(i + 1) % r.length]]))
  const inside = (q: Point) => rings.filter((r) => contains(r, q)).length % 2 === 1
  /** Parte de un lado que cae entre dos valores de un eje, medida en el otro. */
  const within = ([a, b]: [Point, Point], axis: 0 | 1, lo: number, hi: number): [number, number] | undefined => {
    const other = axis === 0 ? 1 : 0, d = b[axis] - a[axis]
    if (Math.max(a[axis], b[axis]) < lo || Math.min(a[axis], b[axis]) > hi) return undefined
    const cut = (v: number) => (d ? Math.min(1, Math.max(0, (v - a[axis]) / d)) : v === lo ? 0 : 1)
    const u = a[other] + (b[other] - a[other]) * cut(lo), v = a[other] + (b[other] - a[other]) * cut(hi)
    return [Math.min(u, v), Math.max(u, v)]
  }
  const free = (x0: number, y0: number, x1: number, y1: number) =>
    inside([(x0 + x1) / 2, (y0 + y1) / 2]) && !sides.some((s) => {
      const r = within(s, 0, x0, x1)
      return r && r[1] >= y0 && r[0] <= y1
    })
  return { sides, inside, within, free }
}

/**
 * Reparte la matriz en piezas. No toca el dibujo: solo calcula posiciones.
 * Con la base recortada hace falta `base`, su contorno: sin él no se colocan pasadores.
 * Sin base no hay dónde unir las piezas, así que la matriz no se divide.
 */
export function divide(size: Size, s: Settings, base?: Loop[]): Division {
  const outlined = s.baseStyle === 'outline'
  const cuts = s.baseStyle === 'none' ? { cutsX: [], cutsY: [] } : s.cutMode === 'grid' ? gridCuts(size, s) : s
  const cutsX = cuts.cutsX.map((f) => f * size.width), cutsY = cuts.cutsY.map((f) => f * size.height)
  const xs = [0, ...cutsX, size.width], ys = [0, ...cutsY, size.height]
  const bed = usable(s)
  const fits = (w: number, h: number) => w <= bed.width + 1e-6 && h <= bed.depth + 1e-6
  const pieces: PieceLayout[] = []
  for (let row = 0; row < ys.length - 1; row++) {
    const j = ys.length - 2 - row
    for (let col = 0; col < xs.length - 1; col++) {
      const width = xs[col + 1] - xs[col], height = ys[j + 1] - ys[j]
      const straight = fits(width, height), turned = !straight && s.allowTurn && fits(height, width)
      const piece: PieceLayout = {
        code: rowName(row) + (col + 1), row, col, x: xs[col], y: ys[j], width, height,
        fits: straight || turned, turned, sockets: [],
      }
      if (outlined && base?.length) piece.edges = clipLoops(base, piece, size, BASE_INSET)
      // Donde no llega la base recortada no hay nada que imprimir.
      if (!piece.edges || piece.edges.length) pieces.push(piece)
    }
  }

  const radius = pinHole(s) / 2
  const shortest = Math.min(...pieces.flatMap((p) => [p.width, p.height]))
  // Con esta profundidad, los agujeros de dos lados vecinos nunca se encuentran.
  const depth = Math.min(DEPTH, shortest / 2 - radius - 1)
  const wanted = s.pins && pieces.length > 1 && !(outlined && !base)
  const possible = depth >= MIN_DEPTH && s.base >= 2 * (radius + THIN_WALL) - 1e-9
  const pins: Pin[] = []
  if (wanted && possible) {
    const corner = depth + radius + 1
    const region = outlined ? area(base!) : undefined
    /** Tramos de una junta en los que un pasador queda rodeado de material a ambos lados. */
    const solid = (axis: 0 | 1, at: number, from: number, length: number): [number, number][] => {
      const whole: [number, number] = [corner, length - corner]
      if (!region) return [whole]
      const wall = radius + 1, reach = depth + 1
      const blocked = region.sides.map((q) => region.within(q, axis, at - reach, at + reach)).filter((q) => q !== undefined)
        .map(([a, b]) => [a - wall - from, b + wall - from]).sort((a, b) => a[0] - b[0])
      const out: [number, number][] = []
      let start = whole[0]
      for (const [a, b] of [...blocked, [whole[1], Infinity]]) {
        const end = Math.min(a, whole[1]), mid = from + (start + end) / 2
        if (end > start && region.inside(axis === 0 ? [at, mid] : [mid, at])) out.push([start, end])
        start = Math.max(start, b)
      }
      return out
    }
    const spots = (axis: 0 | 1, at: number, from: number, length: number) => solid(axis, at, from, length).flatMap(([a, b]) => {
      const span = b - a
      if (span < 10) return [(a + b) / 2]
      const n = Math.max(2, Math.ceil(span / PIN_SPACING) + 1)
      return Array.from({ length: n }, (_, i) => a + (span * i) / (n - 1))
    })
    const hole = (side: Socket['side'], at: number): Socket => ({ side, at, z: s.base / 2, radius, depth })
    const at = new Map(pieces.map((p) => [`${p.row},${p.col}`, p]))
    for (const p of pieces) {
      const right = at.get(`${p.row},${p.col + 1}`), below = at.get(`${p.row + 1},${p.col}`)
      if (right) for (const v of spots(0, right.x, p.y, p.height)) {
        p.sockets.push(hole('right', v))
        right.sockets.push(hole('left', v))
        pins.push({ x: right.x, y: p.y + v, vertical: false })
      }
      if (below) for (const u of spots(1, p.y, p.x, p.width)) {
        p.sockets.push(hole('bottom', u))
        below.sockets.push(hole('top', u))
        pins.push({ x: p.x + u, y: p.y, vertical: true })
      }
    }
  }
  return { cutsX, cutsY, pieces, pins, depth: pins.length ? depth : 0, pinsImpossible: wanted && !pins.length }
}

export interface Piece { layout: PieceLayout; plate: Plate; /** Se pidió código, pero no cabe. */ unlabelled: boolean }

/** Corta el relieve y prepara cada pieza, con sus agujeros y su código, lista para exportar. */
export function cutPieces(loops: Loop[], size: Size, s: Settings, base?: Loop[], division = divide(size, s, base)): Piece[] {
  const { pieces, cutsX, cutsY } = division
  const bare = s.baseStyle === 'none', height = bare ? { base: 0, relief: s.lineHeight } : { base: s.base, relief: s.relief }
  const whole = buildPlate(loops, { ...size, ...height }, bare ? [] : s.baseStyle === 'outline' ? base : undefined)
  if (bare) {
    // Con las uniones, `base` son sus contornos; si no se pueden fundir, las líneas quedan como estaban.
    const fused = base?.length ? fuse(whole, base, jointHeight(s)) : undefined
    const plate = { ...whole, faceDown: s.faceDown, ...(fused && { fused, edges: base }) }
    return [{ layout: pieces[0], plate, unlabelled: false }]
  }
  if (!cutsX.length && !cutsY.length) return [{ layout: pieces[0], plate: whole, unlabelled: false }]
  const used = usedLoops(whole).map((i) => loops[i])
  return pieces.map((layout) => {
    const { width, height: tall, code, sockets, edges } = layout
    const plate = buildPlate(clipLoops(used, layout, size), { width, height: tall, ...height }, edges)
    const shapes = s.labels ? reverseMarks(code, width, tall, division.depth, edges && area(edges).free) : []
    return {
      layout, unlabelled: s.labels && !shapes.length,
      plate: { ...plate, sockets, engraving: { depth: Math.min(ENGRAVING, s.base / 3), shapes } },
    }
  })
}

/** Partes del dibujo que no están unidas a la mayor: al imprimir, cada una sale por separado. */
export function looseParts(pieces: Piece[]): Loop[][] {
  return pieces.flatMap(({ plate, layout }) => {
    if (plate.fused) return plate.fused.bodies
      .map(({ ink }) => ({ loops: ink.map((i) => plate.loops[i]) }))
      .map((b) => ({ ...b, area: b.loops.reduce((sum, l) => sum + signedArea(flatten(l, 0.05)), 0) }))
      .sort((a, b) => b.area - a.area).slice(1).map((b) => b.loops)
    const parts = plate.bodies.map((b) => {
      const loops = b.raised.flatMap((r) => [r.outer, ...r.inner]).map((i) => plate.loops[i])
      const main = b.ground ? plate.edges[-1 - b.ground.outer] : plate.loops[b.raised[0].outer]
      return { loops, area: signedArea(flatten(main, 0.05)) }
    }).sort((a, b) => b.area - a.area)
    return parts.slice(1).map(({ loops }) => loops.map((l) =>
      l.map((q) => ({ line: q.line, p: q.p.map(([x, y]) => [x + layout.x, y + layout.y]) as typeof q.p }))))
  })
}

/** Mueve un corte (en fracciones) sin acercarlo demasiado a sus vecinos. `total` es el lado en milímetros. */
export function moveCut(cuts: number[], index: number, mm: number, total: number): number[] {
  const low = (cuts[index - 1] ?? 0) * total + MIN_PIECE, high = (cuts[index + 1] ?? 1) * total - MIN_PIECE
  const next = low > high ? (low + high) / 2 : Math.min(high, Math.max(low, mm))
  return cuts.map((c, i) => (i === index ? next / total : c))
}

/** Posición permitida más cercana para un corte nuevo; `undefined` si en esa franja no cabe otro. */
export function spotForCut(cuts: number[], mm: number, total: number): number | undefined {
  const edges = [0, ...cuts, 1].map((c) => c * total)
  const next = edges.findIndex((e, j) => j > 0 && e > mm)
  const i = next < 0 ? edges.length - 1 : next
  const low = edges[i - 1] + MIN_PIECE, high = edges[i] - MIN_PIECE
  return low > high ? undefined : Math.min(high, Math.max(low, mm))
}

/** Añade un corte donde se indica, en milímetros. */
export function placeCut(cuts: number[], mm: number, total: number): number[] {
  const spot = spotForCut(cuts, mm, total)
  return spot === undefined ? cuts : [...cuts, spot / total].sort((a, b) => a - b)
}

/** Añade un corte en mitad de la franja más ancha; `undefined` si quedarían piezas demasiado pequeñas. */
export function addCut(cuts: number[], total: number): number[] | undefined {
  const edges = [0, ...cuts, 1]
  let widest = 1
  for (let i = 2; i < edges.length; i++) if (edges[i] - edges[i - 1] > edges[widest] - edges[widest - 1] + 1e-9) widest = i
  if ((edges[widest] - edges[widest - 1]) * total < 2 * MIN_PIECE) return undefined
  return [...cuts, (edges[widest] + edges[widest - 1]) / 2].sort((a, b) => a - b)
}

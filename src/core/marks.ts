import { signedArea, unit, type Point } from './geometry.ts'

// Rótulo por segmentos separados, como una plantilla: ningún trazo se toca ni encierra huecos.
const NODES: Record<string, [Point, Point]> = {
  a: [[0, 2], [1, 2]], b: [[1, 1], [1, 2]], c: [[1, 0], [1, 1]], d: [[0, 0], [1, 0]],
  e: [[0, 0], [0, 1]], f: [[0, 1], [0, 2]], g: [[0, 1], [0.5, 1]], G: [[0.5, 1], [1, 1]],
  h: [[0, 2], [0.5, 1]], i: [[0.5, 1], [0.5, 2]], j: [[1, 2], [0.5, 1]],
  k: [[0, 0], [0.5, 1]], l: [[0.5, 0], [0.5, 1]], m: [[1, 0], [0.5, 1]],
}
export const GLYPHS: Record<string, string> = {
  0: 'abcdef', 1: 'bc', 2: 'abgGed', 3: 'abcdgG', 4: 'fgGbc', 5: 'afgGcd', 6: 'afgGedc', 7: 'abc', 8: 'abcdefgG', 9: 'abcdfgG',
  A: 'abcefgG', B: 'abcdilG', C: 'adef', D: 'abcdil', E: 'adefgG', F: 'aefg', G: 'acdefG', H: 'bcefgG', I: 'adil',
  J: 'bcde', K: 'efgjm', L: 'def', M: 'bcefhj', N: 'bcefhm', O: 'abcdef', P: 'abefgG', Q: 'abcdefm', R: 'abefgGm',
  S: 'afgGcd', T: 'ail', U: 'bcdef', V: 'efkj', W: 'bcefkm', X: 'hjkm', Y: 'hjl', Z: 'ajkd',
}
const WIDTH = 0.8, ADVANCE = 1.05, STROKE = 0.09, ARROW = 0.6
/** Separación entre los sitios que se prueban, en milímetros. */
const STEP = 3
const MIN_HEIGHT = 5, MAX_HEIGHT = 14

function bar(a: Point, b: Point, diagonal: boolean): Point[] {
  const [dx, dy] = unit([b[0] - a[0], b[1] - a[1]])
  // En los extremos se deja hueco para los trazos vecinos.
  const outer = STROKE * (diagonal ? 2.7 : 1.1), inner = STROKE * (diagonal ? 1.6 : 1.1), h = STROKE / 2
  const at = (q: Point, along: number, side: number): Point => [q[0] + dx * along - dy * side, q[1] + dy * along + dx * side]
  return [at(a, outer, h), at(b, -inner, h), at(b, -inner, -h), at(a, outer, -h)]
}

/** Trazos de un código seguido de una flecha hacia arriba, para una letra de altura 1. */
export function label(text: string): { shapes: Point[][]; width: number } {
  const shapes = [...text].flatMap((ch, i) => [...GLYPHS[ch]].map((s) => {
    const [a, b] = NODES[s].map(([x, y]): Point => [STROKE / 2 + x * (WIDTH - STROKE) + i * ADVANCE, STROKE / 2 + (y / 2) * (1 - STROKE)])
    return bar(a, b, 'hjkm'.includes(s))
  }))
  const x = text.length * ADVANCE + 0.2
  const arrow: Point[] = [[0.24, 0], [0.24, 0.5], [0, 0.44], [0.3, 1], [0.6, 0.44], [0.36, 0.5], [0.36, 0]]
  shapes.push(arrow.map(([u, v]) => [x + u, v]))
  return { shapes, width: x + ARROW }
}

/**
 * Código y flecha para el reverso, centrados en la pieza y legibles al darle la vuelta.
 * `border` es la franja ocupada por los pasadores. Si la base no es un rectángulo, `free` dice qué zonas
 * tienen material, y se usa el sitio más centrado y grande. Devuelve una lista vacía si no caben.
 */
export function reverseMarks(text: string, width: number, height: number, border: number, free?: (x0: number, y0: number, x1: number, y1: number) => boolean): Point[][] {
  const { shapes, width: w } = label(text)
  const room = border + 1.5
  let size = Math.min(MAX_HEIGHT, height - 2 * room, (width - 2 * room) / w), cx = width / 2, cy = height / 2
  if (size < MIN_HEIGHT) return []
  if (free) {
    const spots: Point[] = []
    for (let x = room; x <= width - room; x += STEP) for (let y = room; y <= height - room; y += STEP) spots.push([x, y])
    spots.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy)).unshift([cx, cy])
    const fits = (k: number) => spots.find(([x, y]) => {
      const dx = (w * k) / 2 + 1, dy = k / 2 + 1
      return x - dx >= border && y - dy >= border && x + dx <= width - border && y + dy <= height - border && free(x - dx, y - dy, x + dx, y + dy)
    })
    let found = fits(size)
    while (!found && size > MIN_HEIGHT) found = fits(size = Math.max(MIN_HEIGHT, size * 0.75))
    if (!found) return []
    ;[cx, cy] = found
  }
  return shapes.map((shape) => {
    const pts = shape.map(([x, y]): Point => [cx - (x - w / 2) * size, cy + (y - 0.5) * size])
    // El hueco se recorre en sentido horario: el material queda a la izquierda.
    return signedArea(pts) > 0 ? pts.reverse() : pts
  })
}

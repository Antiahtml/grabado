import { describe, expect, it } from 'vitest'
import { findCrossings } from '../src/core/check.ts'
import { clipLoops } from '../src/core/clip.ts'
import { addCut, bedScale, cutPieces, divide, gridCount, manualCuts, moveCut, placeCut, rowName, spotForCut, type Piece } from '../src/core/division.ts'
import { toStep } from '../src/core/export-step.ts'
import { toTriangles } from '../src/core/export-stl.ts'
import { flatten, signedArea, type Loop } from '../src/core/geometry.ts'
import { GLYPHS, label, reverseMarks } from '../src/core/marks.ts'
import { DEFAULTS, type Settings } from '../src/core/settings.ts'
import { DEFAULT_FIT, trace } from '../src/core/trace.ts'

const paint = (size: number, black: (x: number, y: number) => boolean) => ({
  width: size, height: size,
  data: Uint8Array.from({ length: size * size }, (_, i) => (black((i % size) + 0.5, Math.floor(i / size) + 0.5) ? 0 : 255)),
})
const drawing = (black: (x: number, y: number) => boolean, mm = 300, px = 200) =>
  trace(paint(px, black), { threshold: 128, ...DEFAULT_FIT, minArea: 4, widthMm: mm, mirror: false })
const with_ = (change: Partial<Settings> = {}): Settings => ({ ...DEFAULTS, base: 5, bedWidth: 130, bedDepth: 130, ...change })

function openEdges(triangles: number[][][]): number {
  const edges = new Map<string, number>()
  for (const t of triangles) for (let i = 0; i < 3; i++) {
    const a = t[i].map(Math.fround).join(), b = t[(i + 1) % 3].map(Math.fround).join()
    edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1)
  }
  return [...edges].filter(([k, n]) => n !== (edges.get(k.split('|').reverse().join('|')) ?? 0)).length
}
const volume = (triangles: number[][][]) => triangles.reduce((s, [a, b, c]) => s +
  (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0)
const inkArea = (loops: Loop[]) => loops.reduce((s, l) => s + signedArea(flatten(l, 0.005)), 0)

function sound(pieces: Piece[]) {
  for (const { plate } of pieces) {
    expect(findCrossings(plate.loops)).toEqual([])
    expect(openEdges(toTriangles(plate))).toBe(0)
    const uses = new Map<string, string>()
    for (const m of toStep(plate).matchAll(/ORIENTED_EDGE\('',\*,\*,(#\d+),\.(T|F)\.\)/g)) uses.set(m[1], (uses.get(m[1]) ?? '') + m[2])
    for (const u of uses.values()) expect(['TF', 'FT']).toContain(u)
  }
}
const r = (x: number, y: number) => Math.hypot(x - 100, y - 100)
const rings = drawing((x, y) => r(x, y) < 90 && Math.floor(r(x, y) / 12) % 2 === 0)
const square = { width: 300, height: 300 }

describe('reparto', () => {
  it('usa las menos piezas posibles y solo gira si ahorra', () => {
    const bed = { bedWidth: 210, bedDepth: 110, bedMargin: 5 }
    expect(gridCount({ width: 200, height: 100 }, with_(bed))).toEqual({ cols: 1, rows: 1 })
    expect(gridCount({ width: 100, height: 200 }, with_(bed))).toEqual({ cols: 1, rows: 1 })
    expect(gridCount({ width: 100, height: 200 }, with_({ ...bed, allowTurn: false }))).toEqual({ cols: 1, rows: 2 })
    expect(divide({ width: 100, height: 200 }, with_(bed)).pieces[0]).toMatchObject({ turned: true, fits: true })
  })

  it('ordena los códigos desde arriba a la izquierda y conserva el tamaño total', () => {
    const { pieces } = divide(square, with_())
    expect(pieces.map((p) => p.code)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3'])
    expect(pieces[0]).toMatchObject({ x: 0, y: 200 })
    expect(pieces.reduce((s, p) => s + p.width * p.height, 0)).toBeCloseTo(90000)
    expect([rowName(25), rowName(26), rowName(27)]).toEqual(['Z', 'AA', 'AB'])
  })

  it('marca las piezas manuales que no caben sin tocar los cortes', () => {
    const d = divide(square, with_({ cutMode: 'manual', cutsX: [0.2], cutsY: [0.5] }))
    expect(d.cutsX).toEqual([60])
    expect(d.pieces.every((p) => !p.fits)).toBe(true)
  })

  it('enfrenta los agujeros de las piezas vecinas y no los cruza dentro de una', () => {
    for (const s of [with_(), with_({ cutMode: 'manual', cutsX: [0.07, 0.14, 0.6], cutsY: [0.31, 0.38] })]) {
      const { pieces, pins } = divide(square, s)
      const global = pieces.flatMap((p) => p.sockets.map((q) => ({
        right: [p.x + p.width, p.y + q.at], left: [p.x, p.y + q.at], top: [p.x + q.at, p.y + p.height], bottom: [p.x + q.at, p.y],
      }[q.side]).map((v) => v.toFixed(4)).join()))
      expect(new Set(global).size).toBe(pins.length)
      expect(global.length).toBe(2 * pins.length)
      for (const p of pieces) {
        const boxes = p.sockets.map(({ side, at, radius: k, depth: d }) => ({
          left: [0, at - k, d, at + k], right: [p.width - d, at - k, p.width, at + k],
          bottom: [at - k, 0, at + k, d], top: [at - k, p.height - d, at + k, p.height],
        }[side]))
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false)
        }))
      }
    }
  })

  it('al pasar a cortes a mano conserva las piezas de la cuadrícula', () => {
    // Los cortes guardados de antes no cuentan: manda lo que se ve.
    for (const s of [with_(), with_({ bedWidth: 90 }), with_({ cutsX: [0.2] }), with_({ bedWidth: 500, bedDepth: 500, cutsX: [0.2] })]) {
      expect(divide(square, { ...s, cutMode: 'manual', ...manualCuts(square, s) })).toEqual(divide(square, s))
    }
    expect(divide(square, with_()).pieces.length).toBeGreaterThan(1)
  })

  it('no toca los cortes si ya eran a mano', () => {
    expect(manualCuts(square, with_({ cutMode: 'manual', cutsX: [0.2], cutsY: [] }))).toEqual({ cutsX: [0.2], cutsY: [] })
  })

  it('mueve y añade cortes sin crear piezas minúsculas', () => {
    expect(moveCut([0.3, 0.6], 0, 500, 100)).toEqual([0.4, 0.6])
    expect(moveCut([0.3, 0.6], 1, 0, 100)).toEqual([0.3, 0.5])
    expect(addCut([0.5, 0.75], 300)).toEqual([0.25, 0.5, 0.75])
    expect(addCut([0.5], 60)).toBeUndefined()
  })

  it('coloca un corte donde se indica, sin pegarlo a otro ni al borde', () => {
    expect(placeCut([], 120, 300)).toEqual([0.4])
    expect(placeCut([0.4], 60, 300)).toEqual([0.2, 0.4])
    expect(spotForCut([0.4], 125, 300)).toBe(140)
    expect(spotForCut([], 0, 300)).toBe(20)
    expect(spotForCut([], 300, 300)).toBe(280)
    expect(spotForCut([0.1], 10, 300)).toBeUndefined()
    expect(placeCut([0.1], 10, 300)).toEqual([0.1])
  })

  it('calcula el tamaño que llena la cama sin dividir la matriz', () => {
    const size = { width: 400, height: 200 }, s = with_({ bedWidth: 210, bedDepth: 410, bedMargin: 5 })
    const k = bedScale(size, s)
    expect(k).toBe(1)
    expect(bedScale(size, { ...s, allowTurn: false })).toBe(0.5)
    expect(divide(size, s).pieces).toHaveLength(1)
    expect(divide({ width: 404, height: 202 }, s).pieces.length).toBeGreaterThan(1)
  })

  it('no pone pasadores si la base no da para ellos', () => {
    expect(divide(square, with_({ base: 2 }))).toMatchObject({ pins: [], depth: 0, pinsImpossible: true })
    expect(divide(square, with_({ base: 2, pins: false })).pinsImpossible).toBe(false)
  })
})

describe('piezas', () => {
  it('conserva todo el relieve al cortar y cierra los sólidos', () => {
    const pieces = cutPieces(rings, square, with_())
    sound(pieces)
    const cut = pieces.reduce((s, p) => s + inkArea(p.plate.loops), 0)
    expect(Math.abs(cut / inkArea(rings) - 1)).toBeLessThan(0.002)
  })

  it('no desplaza ningún contorno', () => {
    for (const { layout, plate } of cutPieces(rings, square, with_())) {
      for (const l of plate.loops) for (const s of l) {
        if (s.line) continue
        for (const [x, y] of flatten([s], 0.01)) {
          const d = Math.hypot(x + layout.x - 150, y + layout.y - 150)
          expect(Math.min(...[1, 2, 3, 4, 5, 6, 7, 7.5].map((k) => Math.abs(d - k * 18)))).toBeLessThan(0.8)
        }
      }
    }
  })

  it('resta el volumen de agujeros y rótulos', () => {
    const measure = (s: Settings) => cutPieces([], square, s).reduce((v, p) => v + volume(toTriangles(p.plate, 0.005)), 0)
    const plain = measure(with_({ pins: false, labels: false }))
    expect(plain).toBeCloseTo(300 * 300 * 5, 3)
    const s = with_({ labels: false }), d = divide(square, s)
    const polygon = 16 * Math.sin(Math.PI / 16) * (1.95 / 2) ** 2
    expect(plain - measure(s)).toBeCloseTo(2 * d.pins.length * polygon * d.depth, 3)
    const labels = plain - measure(with_({ pins: false }))
    expect(labels).toBeGreaterThan(0)
  })

  it('resiste cortes sobre bordes rectos del dibujo y formas densas', () => {
    const half = drawing((x, y) => (x < 100) !== (y < 100))
    sound(cutPieces(half, square, with_({ cutMode: 'manual', cutsX: [0.5], cutsY: [0.5] })))
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const dots = Array.from({ length: 420 }, () => [random() * 200, random() * 200, 2 + random() * 5])
    const dense = drawing((x, y) => dots.some(([a, b, c]) => Math.hypot(x - a, y - b) < c))
    for (let i = 0; i < 6; i++) {
      const pieces = cutPieces(dense, square, with_({ cutMode: 'manual', cutsX: [0.2 + i * 0.013, 0.6 + i * 0.011], cutsY: [0.35 + i * 0.017] }))
      sound(pieces)
      expect(Math.abs(pieces.reduce((s, p) => s + inkArea(p.plate.loops), 0) / inkArea(dense) - 1)).toBeLessThan(0.003)
    }
  })

  it('con toda la superficie en relieve, cada pieza queda llena', () => {
    const all = drawing(() => true)
    const pieces = cutPieces(all, square, with_())
    sound(pieces)
    for (const p of pieces) expect(p.plate.loops).toHaveLength(1)
  })

  it('una línea que roza el corte no rompe nada', () => {
    const l: Loop = [
      { line: false, p: [[10, 10], [60, 10], [60, 40], [10, 40]] }, { line: true, p: [[10, 40], [10, 40], [10, 10], [10, 10]] },
    ]
    const tip = 47.5
    for (const e of [-0.02, -0.011, -0.01, -0.00999, 0, 0.00999, 0.01, 0.011]) {
      expect(() => clipLoops([l], { x: 0, y: 0, width: tip + e, height: 50 }, { width: 100, height: 50 })).not.toThrow()
      expect(() => clipLoops([l], { x: tip + e, y: 0, width: 50, height: 50 }, { width: 100, height: 50 })).not.toThrow()
    }
  })
})

describe('rótulo', () => {
  it('ningún trazo toca a otro, en ninguna letra', () => {
    for (const text of [...Object.keys(GLYPHS), 'AB12']) {
      const { shapes } = label(text)
      const loops = shapes.map((s): Loop => s.map((a, i) => ({ line: true, p: [a, a, s[(i + 1) % s.length], s[(i + 1) % s.length]] })))
      expect(findCrossings(loops), text).toEqual([])
      const gap = Math.min(...shapes.flatMap((a, i) => shapes.slice(i + 1).flatMap((b) =>
        a.flatMap((p) => b.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))))))
      expect(gap, text).toBeGreaterThan(0.04)
    }
  })

  it('queda dentro de la pieza y se omite si no cabe', () => {
    for (const [x, y] of reverseMarks('A1', 60, 40, 8).flat()) {
      expect(x > 9 && x < 51 && y > 9 && y < 31).toBe(true)
    }
    expect(reverseMarks('A1', 25, 25, 8)).toEqual([])
  })
})

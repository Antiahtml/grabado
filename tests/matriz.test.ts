import { describe, expect, it } from 'vitest'
import { findCrossings } from '../src/core/check.ts'
import { toDxf } from '../src/core/export-dxf.ts'
import { toStep } from '../src/core/export-step.ts'
import { toStl, toTriangles } from '../src/core/export-stl.ts'
import { flatten, signedArea } from '../src/core/geometry.ts'
import { buildPlate } from '../src/core/plate.ts'
import { DEFAULT_FIT, trace, type GrayImage } from '../src/core/trace.ts'

const paint = (size: number, black: (x: number, y: number) => boolean): GrayImage => ({
  width: size, height: size,
  data: Uint8Array.from({ length: size * size }, (_, i) => (black((i % size) + 0.5, Math.floor(i / size) + 0.5) ? 0 : 255)),
})
const options = { threshold: 128, ...DEFAULT_FIT, minArea: 4, widthMm: 100, mirror: false }
const size = { width: 100, height: 100, base: 3, relief: 2 }
const r = (x: number, y: number) => Math.hypot(x - 100, y - 100)
// Diana: anillo, hueco y un punto dentro del hueco.
const target = paint(200, (x, y) => (r(x, y) < 80 && r(x, y) > 40) || r(x, y) < 15)

function openEdges(triangles: number[][][]): number {
  const edges = new Map<string, number>()
  for (const t of triangles) for (let i = 0; i < 3; i++) {
    const a = t[i].join(), b = t[(i + 1) % 3].join()
    edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1)
  }
  return [...edges].filter(([k, n]) => n !== (edges.get(k.split('|').reverse().join('|')) ?? 0)).length
}
const volume = (triangles: number[][][]) => triangles.reduce((s, [a, b, c]) => s +
  (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0)

describe('de imagen a matriz', () => {
  const plate = buildPlate(trace(target, options), size)

  it('convierte círculos de píxeles en pocas curvas y fieles', () => {
    expect(plate.loops).toHaveLength(3)
    expect(plate.loops.flat().length).toBeLessThan(40)
    for (const l of plate.loops) for (const [x, y] of flatten(l, 0.01)) {
      const d = Math.hypot(x - 50, y - 50)
      expect(Math.min(...[40, 20, 7.5].map((k) => Math.abs(d - k)))).toBeLessThan(0.4)
    }
  })

  it('distingue relieve, huecos e islas', () => {
    expect(plate.raised).toHaveLength(2)
    expect(plate.floor).toHaveLength(2)
    expect(plate.raised.map((x) => x.inner.length).sort()).toEqual([0, 1])
  })

  it('genera un STL cerrado con el volumen esperado', () => {
    const t = toTriangles(plate)
    expect(openEdges(t)).toBe(0)
    const ink = Math.PI * (40 ** 2 - 20 ** 2 + 7.5 ** 2)
    expect(Math.abs(volume(t) - (100 * 100 * 3 + ink * 2)) / 30000).toBeLessThan(0.005)
    expect(toStl(t).length).toBe(84 + t.length * 50)
  })

  it('usa cada arista del STEP exactamente dos veces, una en cada sentido', () => {
    const uses = new Map<string, string[]>()
    for (const m of toStep(plate).matchAll(/ORIENTED_EDGE\('',\*,\*,(#\d+),\.(T|F)\.\)/g)) {
      uses.set(m[1], [...(uses.get(m[1]) ?? []), m[2]])
    }
    expect(uses.size).toBeGreaterThan(0)
    for (const u of uses.values()) expect(u.sort()).toEqual(['F', 'T'])
  })

  it('exporta el DXF en milímetros y con curvas', () => {
    const dxf = toDxf(plate)
    expect(dxf).toContain('$INSUNITS\n70\n4\n')
    expect(dxf).toContain('\nSPLINE\n')
  })

  it('aplica el espejo sin invertir relieve y fondo', () => {
    const corner = paint(100, (x, y) => x < 30 && y < 30)
    const xs = (mirror: boolean) => flatten(trace(corner, { ...options, mirror })[0], 0.01)
    expect(Math.max(...xs(false).map((p) => p[0]))).toBeCloseTo(30, 0)
    expect(Math.min(...xs(true).map((p) => p[0]))).toBeCloseTo(70, 0)
    expect(signedArea(xs(true))).toBeGreaterThan(0)
    expect(Math.min(...xs(false).map((p) => p[1]))).toBeCloseTo(70, 0)
  })

  it('evita cruces y deja el STL cerrado en un dibujo muy denso', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const dots = Array.from({ length: 420 }, () => [random() * 200, random() * 200, 2 + random() * 5])
    const dense = paint(200, (x, y) => dots.some(([a, b, c]) => Math.hypot(x - a, y - b) < c))
    const busy = buildPlate(trace(dense, options), size)
    expect(busy.loops.length).toBeGreaterThan(30)
    expect(findCrossings(busy.loops)).toEqual([])
    expect(openEdges(toTriangles(busy))).toBe(0)
  })

  it('cierra el STL cuando varias manchas tocan el mismo borde', () => {
    const teeth = buildPlate(trace(paint(200, (x, y) => y > 150 && x % 40 < 20), options), size)
    expect(teeth.raised).toHaveLength(5)
    expect(openEdges(toTriangles(teeth))).toBe(0)
  })

  it('cierra el STL cuando una sola mancha toca el borde varias veces', () => {
    const comb = buildPlate(trace(paint(200, (x, y) => y > 100 && (y < 130 || x % 40 < 20)), options), size)
    expect(comb.raised).toHaveLength(1)
    expect(openEdges(toTriangles(comb))).toBe(0)
  })

  it('mantiene cerrado un dibujo que llega hasta el canto', () => {
    const full = buildPlate(trace(paint(100, (x) => x < 60), options), size)
    expect(findCrossings(full.loops)).toEqual([])
    expect(openEdges(toTriangles(full))).toBe(0)
  })
})

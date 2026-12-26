import { describe, expect, it } from 'vitest'
import { findCrossings } from '../src/core/check.ts'
import { cutPieces, divide, looseParts, type Piece } from '../src/core/division.ts'
import { toDxf } from '../src/core/export-dxf.ts'
import { toStep } from '../src/core/export-step.ts'
import { toStl, toTriangles, turnOver } from '../src/core/export-stl.ts'
import { contains, flatten, signedArea, type Loop } from '../src/core/geometry.ts'
import { findJoints } from '../src/core/joints.ts'
import { buildPlate } from '../src/core/plate.ts'
import { readSettings } from '../src/core/project.ts'
import { DEFAULTS, placement, thickness, type Settings } from '../src/core/settings.ts'
import { silhouette } from '../src/core/silhouette.ts'
import { DEFAULT_FIT, trace } from '../src/core/trace.ts'

const PX = 240
const drawing = (black: (x: number, y: number) => boolean, mm = 300) => trace({
  width: PX, height: PX, data: Uint8Array.from({ length: PX * PX }, (_, i) => (black(i % PX + 0.5, Math.floor(i / PX) + 0.5) ? 0 : 255)),
}, { threshold: 128, ...DEFAULT_FIT, minArea: 4, widthMm: mm, mirror: false })
const with_ = (change: Partial<Settings>): Settings => ({ ...DEFAULTS, base: 5, bedWidth: 130, bedDepth: 130, baseStyle: 'outline', ...change })
const size = { width: 300, height: 300 }

/** Flor de líneas unidas: centro macizo, radios y borde de cada pétalo. */
const flower = drawing((x, y) => {
  const dx = x - 120, dy = y - 120, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), edge = 75 + 25 * Math.abs(Math.cos(2.5 * a))
  return r < 18 || Math.abs(r - edge) < 2.5 || (r < edge && Math.abs(Math.sin(5 * a)) * r < 6)
})
let seed = 11
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const dots = Array.from({ length: 60 }, () => [random() * PX, random() * PX, 3 + random() * 9])
const loose = drawing((x, y) => dots.some(([a, b, c]) => Math.hypot(x - a, y - b) < c))

const volume = (t: number[][][]) => t.reduce((s, [a, b, c]) => s +
  (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0)
const area = (loops: Loop[]) => loops.reduce((s, l) => s + signedArea(flatten(l, 0.005)), 0)

function sound(pieces: Piece[]) {
  for (const { plate } of pieces) {
    expect(findCrossings(plate.fused ? plate.loops : [...plate.loops, ...plate.edges])).toEqual([])
    const edges = new Map<string, number>()
    for (const t of toTriangles(plate)) for (let i = 0; i < 3; i++) {
      const k = `${t[i].map(Math.fround).join()}|${t[(i + 1) % 3].map(Math.fround).join()}`
      edges.set(k, (edges.get(k) ?? 0) + 1)
    }
    expect([...edges].filter(([k, n]) => n !== edges.get(k.split('|').reverse().join('|')))).toEqual([])
    const step = toStep(plate), uses = new Map<string, string>()
    for (const m of step.matchAll(/ORIENTED_EDGE\('',\*,\*,(#\d+),\.(T|F)\.\)/g)) uses.set(m[1], (uses.get(m[1]) ?? '') + m[2])
    for (const u of uses.values()) expect(['TF', 'FT']).toContain(u)
    expect(step.match(/MANIFOLD_SOLID_BREP/g)).toHaveLength((plate.fused ?? plate).bodies.length)
  }
}

describe('base recortada', () => {
  it('rodea el dibujo con el margen pedido, sin salirse de la matriz', () => {
    const margin = 4, base = silhouette(flower, size, margin)
    const ink = flower.flatMap((l) => flatten(l, 0.05)
      .flatMap(([x, y], i, all) => [0, 0.25, 0.5, 0.75].map((k): [number, number] => [x + (all[(i + 1) % all.length][0] - x) * k, y + (all[(i + 1) % all.length][1] - y) * k])))
    const rings = base.map((l) => flatten(l, 0.05))
    for (const q of ink.filter((_, i) => i % 5 === 0)) expect(rings.filter((r) => contains(r, q)).length % 2).toBe(1)
    for (const [x, y] of rings.flat()) {
      expect(x > 0 && y > 0 && x < 300 && y < 300).toBe(true)
      expect(Math.abs(Math.min(...ink.map(([a, b]) => Math.hypot(a - x, b - y))) - margin)).toBeLessThan(0.6)
    }
    expect(area(base)).toBeLessThan(0.75 * 300 * 300)
  })

  const drawings = { flor: flower, manchas: loose }
  const cases = (margins: number[]) => (['flor', 'manchas'] as const).flatMap((name) => margins.map((margin) => ({ name, margin })))

  it.each(cases([1, 2, 3, 5]))('no se rehace con miles de tramos rectos: $name, margen $margin', ({ name, margin }) => {
    const base = silhouette(drawings[name], size, margin)
    expect(base.filter((l) => l.length > 40 && l.every((q) => q.line))).toEqual([])
  })

  it.each(cases([1, 3, 9]))('da sólidos cerrados, enteros o divididos, y ahorra material: $name, margen $margin', ({ name, margin: baseMargin }) => {
    const ink = drawings[name], base = silhouette(ink, size, baseMargin)
    const [whole] = cutPieces(ink, size, with_({ baseMargin, bedWidth: 400, bedDepth: 400 }), base)
    sound([whole])
    expect(volume(toTriangles(whole.plate, 0.005)) / (area(base) * 5 + area(ink) * 2)).toBeCloseTo(1, 3)
    sound(cutPieces(ink, size, with_({ baseMargin }), base))
  })

  it('solo pone pasadores donde hay material a los dos lados', () => {
    const base = silhouette(flower, size, 5), d = divide(size, with_({}), base)
    expect(d.pins.length).toBeGreaterThan(3)
    expect(d.pieces.reduce((n, p) => n + p.sockets.length, 0)).toBe(2 * d.pins.length)
    const pieces = cutPieces(flower, size, with_({ labels: false }), base)
    const less = cutPieces(flower, size, with_({ labels: false, pins: false }), base)
    const sum = (list: Piece[]) => list.reduce((v, p) => v + volume(toTriangles(p.plate, 0.005)), 0)
    const polygon = 16 * Math.sin(Math.PI / 16) * (1.95 / 2) ** 2
    expect(sum(less) - sum(pieces)).toBeCloseTo(2 * d.pins.length * polygon * d.depth, 1)
    expect(divide(size, with_({})).pins).toEqual([])
  })

  it('omite las piezas en las que no hay nada', () => {
    const corner = drawing((x, y) => Math.hypot(x - 40, y - 40) < 25 || Math.hypot(x - 200, y - 200) < 25)
    const base = silhouette(corner, size, 3)
    const pieces = cutPieces(corner, size, with_({ cutMode: 'manual', cutsX: [0.5], cutsY: [0.5] }), base)
    expect(pieces.map((p) => p.layout.code)).toEqual(['A1', 'B2'])
    sound(pieces)
  })

  it('el código del reverso queda dentro de la base', () => {
    const base = silhouette(flower, size, 5)
    for (const { plate } of cutPieces(flower, size, with_({}), base)) {
      const rings = plate.edges.map((l) => flatten(l, 0.05))
      for (const q of plate.engraving!.shapes.flat()) expect(rings.filter((r) => contains(r, q)).length % 2).toBe(1)
    }
  })
})

describe('sin base', () => {
  const s = with_({ baseStyle: 'none', lineHeight: 4 })
  it('levanta solo las líneas, sin dividirlas', () => {
    const pieces = cutPieces(flower, size, s)
    expect(pieces).toHaveLength(1)
    expect(pieces[0].layout.fits).toBe(false)
    sound(pieces)
    const t = toTriangles(pieces[0].plate, 0.005)
    expect(volume(t) / (area(flower) * 4)).toBeCloseTo(1, 4)
    expect(Math.max(...t.flat().map((v) => v[2]))).toBe(4)
    expect(toDxf(pieces[0].plate)).not.toContain('LWPOLYLINE')
    expect(thickness(s)).toBe(4)
  })

  it('cuenta los trozos sueltos', () => {
    expect(looseParts(cutPieces(flower, size, s))).toHaveLength(0)
    const pieces = cutPieces(loose, size, s)
    sound(pieces)
    expect(looseParts(pieces)).toHaveLength(loose.filter((l) => signedArea(flatten(l, 0.05)) > 0).length - 1)
    const near = silhouette(loose, size, 1), far = silhouette(loose, size, 15), one = with_({ bedWidth: 400, bedDepth: 400 })
    expect(looseParts(cutPieces(loose, size, one, far)).length).toBeLessThan(looseParts(cutPieces(loose, size, one, near)).length)
  })
})

describe('uniones entre trozos sueltos', () => {
  const s = with_({ baseStyle: 'none', lineHeight: 5, joinLoose: true, joinHeight: 2 })
  const joints = (ink: Loop[]) => findJoints(buildPlate(ink, { ...size, base: 0, relief: 5 }, []))
  const parallel = drawing((x, y) => x > 30 && x < 210 && [60, 72, 90, 130, 180].some((c) => Math.abs(y - c) < 2))
  const rings = drawing((x, y) => [8, 30, 60, 100].some((r) => Math.abs(Math.hypot(x - 120, y - 120) - r) < 3))
  const cases = { manchas: loose, paralelas: parallel, anillos: rings }

  it.each(Object.keys(cases) as (keyof typeof cases)[])('deja una sola pieza cerrada sin tocar la cara que entinta: %s', (name) => {
    const ink = cases[name], { loops, gaps } = joints(ink)
    const before = looseParts(cutPieces(ink, size, s)).length
    expect(gaps).toHaveLength(before)
    const [piece] = cutPieces(ink, size, s, loops), { fused } = piece.plate
    expect(fused?.bodies).toHaveLength(1)
    expect(looseParts([piece])).toEqual([])
    sound([piece])
    const t = toTriangles(piece.plate, 0.005)
    expect(volume(t) / (area(ink) * 5 + fused!.area * 2)).toBeCloseTo(1, 3)
    // La superficie a la altura máxima es exactamente la del dibujo.
    const top = t.filter((q) => q.every((v) => v[2] === 5)).reduce((sum, q) => sum + signedArea(q.map(([x, y]) => [x, y])), 0)
    expect(top / area(ink)).toBeCloseTo(1, 4)
  })

  it('las uniones a mano refuerzan, sustituyen a las automáticas y se descartan si no tocan nada', () => {
    const plate = buildPlate(rings, { ...size, base: 0, relief: 5 }, [])
    // De lado a lado por el centro: une los cuatro anillos ella sola.
    const across = { a: [30, 150] as [number, number], b: [270, 150] as [number, number], width: 8 }
    const far = { a: [5, 5] as [number, number], b: [20, 5] as [number, number], width: 6 }
    const j = findJoints(plate, [across, far], true)
    expect([j.gaps.length, j.spans.length, j.idle]).toEqual([0, 1, [1]])
    expect(j.spans[0]).toBeGreaterThan(30)
    const [piece] = cutPieces(rings, size, { ...s, joinLoose: false }, j.loops)
    expect(piece.plate.fused?.bodies).toHaveLength(1)
    sound([piece])
    // Sobre un dibujo ya unido añade material, sin tocar la cara que entinta.
    const extra = findJoints(buildPlate(flower, { ...size, base: 0, relief: 5 }, []), [{ a: [90, 60], b: [210, 240], width: 10 }], false)
    const [strong] = cutPieces(flower, size, { ...s, joinLoose: false }, extra.loops)
    sound([strong])
    expect(strong.plate.fused!.area).toBeGreaterThan(300)
    expect(volume(toTriangles(strong.plate, 0.005)) / (area(flower) * 5 + strong.plate.fused!.area * 2)).toBeCloseTo(1, 3)
  })

  it('los puntos de las uniones a mano siguen a la imagen', () => {
    const source = { width: 800, height: 600 }
    const settings = { ...DEFAULTS, rotation: 30, mirror: true, crop: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 } }
    const { toPlate, toImage } = placement(source, settings)
    const [u, v] = toImage(toPlate([0.2, -0.1]))
    expect(u).toBeCloseTo(0.2, 9)
    expect(v).toBeCloseTo(-0.1, 9)
    // Sin giro ni recorte, el centro de la imagen es el de la matriz, y arriba a la izquierda pasa a la derecha.
    const plain = placement(source, { ...DEFAULTS, longSide: 160 })
    expect(plain.toPlate([0, 0])).toEqual([80, 60])
    expect(plain.toPlate([-0.5, -0.375])).toEqual([160, 120])
  })

  it('no añade nada si todo está unido', () => {
    const { loops } = joints(flower)
    expect(loops).toEqual([])
    expect(cutPieces(flower, size, s, loops)[0].plate.fused).toBeUndefined()
  })

  it('boca abajo gira la pieza sin reflejarla', () => {
    for (const joinLoose of [true, false]) {
      const [piece] = cutPieces(loose, size, { ...s, joinLoose, faceDown: true }, joinLoose ? joints(loose).loops : undefined)
      sound([piece])
      const up = toTriangles(piece.plate), down = turnOver(up, piece.plate)
      expect(volume(down)).toBeCloseTo(volume(up), 3)
      expect(up[0].map(([x, y, z]) => [300 - x, y, 5 - z])).toEqual(down[0])
      expect(toStl(down).length).toBe(84 + 50 * up.length)
      const z = [...toStep(piece.plate).matchAll(/CARTESIAN_POINT\('',\([^,]+,[^,]+,([^)]+)\)/g)].map((m) => +m[1])
      expect([Math.min(...z), Math.max(...z)]).toEqual([0, 5])
      expect(z.includes(3)).toBe(joinLoose)
    }
  })
})

it('el tipo de base se guarda y se lee con el proyecto', () => {
  expect(readSettings({ baseStyle: 'none', lineHeight: 6 })).toMatchObject({ baseStyle: 'none', lineHeight: 6 })
  expect(readSettings({ joinLoose: true, joinHeight: 3, faceDown: true })).toMatchObject({ joinLoose: true, joinHeight: 3, faceDown: true })
  expect(readSettings({ bars: [[0, 0, 0.1, 0.2], [1, 2], [0, 0, 9, 0], 'x'], barWidth: 8 })).toMatchObject({ bars: [[0, 0, 0.1, 0.2]], barWidth: 8 })
  expect(readSettings({ baseStyle: 'raro', baseMargin: 99 })).toMatchObject({ baseStyle: 'full', baseMargin: 20 })
})

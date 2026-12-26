import { describe, expect, it } from 'vitest'
import { DEFAULTS, overPlate, placement, plateSize, type Settings } from '../src/core/settings.ts'
import { CAPAS, tieneCapa } from '../src/ui/capas.tsx'

const source = { width: 400, height: 300 }
const casos: [string, Partial<Settings>][] = [
  ['sin cambios', {}],
  ['girada', { rotation: 90 }],
  ['enderezada', { rotation: 7 }],
  ['recortada', { crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } }],
  ['girada, recortada y sin espejo', { rotation: 200, crop: { x: 0.25, y: 0.1, w: 0.6, h: 0.5 }, mirror: false }],
]

describe('capa del original', () => {
  it.each(casos)('cae sobre el relieve: %s', (_, cambios) => {
    const s = { ...DEFAULTS, ...cambios }, size = plateSize(source, s), width = 800, k = width / size.width
    const [a, b, c, d, e, f] = overPlate(source, s, width, s.mirror)
    const { toPlate } = placement(source, s), unit = Math.max(source.width, source.height)
    for (const [px, py] of [[0, 0], [400, 0], [123, 45], [400, 300]]) {
      const [x, y] = toPlate([(px - source.width / 2) / unit, (py - source.height / 2) / unit])
      // El recorte se redondea a píxeles enteros, igual que en el cálculo.
      expect(a * px + c * py + e).toBeCloseTo(x * k, 4)
      expect(b * px + d * py + f).toBeCloseTo((size.height - y) * k, 4)
    }
  })
})

describe('capas de cada vista', () => {
  it('la matriz las tiene todas; la estampa, sin cortes ni cama; el 3D, ninguna', () => {
    expect(CAPAS.filter((id) => tieneCapa('pieces', id))).toEqual([...CAPAS])
    expect(CAPAS.filter((id) => tieneCapa('image', id))).toEqual(['notices', 'relief', 'original'])
    expect(CAPAS.filter((id) => tieneCapa('3d', id))).toEqual([])
  })
})

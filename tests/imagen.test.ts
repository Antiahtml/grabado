import { describe, expect, it } from 'vitest'
import { checkDetail, distanceTo, findThin, toGray } from '../src/core/image.ts'

const W = 120, H = 80
const ink = (black: (x: number, y: number) => boolean) =>
  Uint8Array.from({ length: W * H }, (_, i) => (black(i % W, (i / W) | 0) ? 1 : 0))
const field = (mask: Uint8Array) => Float64Array.from(mask, (v) => (v ? 0 : 255))
const plain = { brightness: 0, contrast: 0, invert: false }

describe('ajustes de imagen', () => {
  it('trata lo transparente como papel', () => {
    expect(Array.from(toGray([0, 0, 0, 0, 0, 0, 0, 255], 2, 1, plain).data)).toEqual([255, 0])
    expect(Array.from(toGray([0, 0, 0, 0, 0, 0, 0, 255], 2, 1, { ...plain, invert: true }).data)).toEqual([0, 255])
  })

  it('aplica brillo y contraste en el sentido esperado', () => {
    const px = [100, 100, 100, 255]
    const v = (t: object) => toGray(px, 1, 1, { ...plain, ...t }).data[0]
    expect(v({})).toBe(100)
    expect(v({ brightness: 30 })).toBeGreaterThan(100)
    expect(v({ contrast: 50 })).toBeLessThan(100)
  })
})

describe('trazos finos', () => {
  it('calcula distancias exactas', () => {
    const d = distanceTo(ink((x, y) => (x === 10 && y === 10) || (x === 50 && y === 40)), W, H)
    expect(d[14 * W + 13]).toBeCloseTo(5)
    expect(d[40 * W + 53]).toBeCloseTo(3)
  })

  it('marca una línea fina y respeta las gruesas y sus esquinas', () => {
    const r = findThin(ink((x, y) => (y >= 10 && y < 13 && x > 10 && x < 100) || (y > 30 && y < 60 && x > 20 && x < 90)), W, H, 6)
    expect(r.count).toBe(1)
    expect(r.mask[11 * W + 50]).toBe(1)
    expect(r.mask[31 * W + 21]).toBe(0)
  })

  it('no marca una línea que tiene justo el ancho mínimo', () => {
    for (const width of [4, 5, 6, 7]) {
      expect(findThin(ink((_, y) => y >= 20 && y < 20 + width), W, H, width).count).toBe(0)
    }
  })

  it('detecta blancos demasiado estrechos', () => {
    const f = field(ink((x, y) => x > 20 && x < 100 && y > 20 && y < 60 && !(y === 40 || y === 41)))
    const r = checkDetail(f, W, H, 128, 6, false)
    expect(r.lines).toBe(0)
    expect(r.gaps).toBe(1)
    expect(r.thickened).toBeUndefined()
  })

  it('solo engrosa si se pide, hasta el ancho mínimo', () => {
    const f = field(ink((x, y) => y >= 40 && y < 42 && x > 10 && x < 110))
    const r = checkDetail(f, W, H, 128, 6, true)
    expect(r.lines).toBe(1)
    const column = Array.from({ length: H }, (_, y) => r.thickened![y * W + 60]).filter((v) => v < 128).length
    expect(column).toBeGreaterThanOrEqual(5)
    expect(column).toBeLessThanOrEqual(8)
    expect(checkDetail(r.thickened!, W, H, 128, 6, false).lines).toBe(0)
  })
})

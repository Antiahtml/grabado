import { describe, expect, it } from 'vitest'
import { cambiar, deshacer, hayPasado, historial, rehacer } from '../src/core/historial.ts'
import { atajoDe } from '../src/ui/atajos.ts'
import { acercar, ENCAJADA, mover, visible, ZOOM } from '../src/ui/camara.ts'

const drag = (id: number) => ({ id, typed: false, time: 0 })
const typed = (id: number, time: number) => ({ id, typed: true, time })
const start = historial({ a: 0, b: 0, list: [] as number[] })

describe('deshacer y rehacer', () => {
  it('un arrastre entero se deshace de una vez, aunque cambie varios ajustes', () => {
    let h = start
    for (let a = 1; a <= 30; a++) h = cambiar(h, { a }, drag(1))
    h = cambiar(h, { b: 5 }, drag(1))
    h = cambiar(h, { a: 99 }, drag(2))
    expect(deshacer(h).now).toMatchObject({ a: 30, b: 5 })
    expect(deshacer(deshacer(h)).now).toEqual(start.now)
    expect(rehacer(rehacer(deshacer(deshacer(h)))).now).toEqual(h.now)
  })
  it('escribir seguido es un cambio, y una pausa u otro ajuste lo separan', () => {
    let h = cambiar(start, { a: 1 }, typed(1, 0))
    h = cambiar(h, { a: 12 }, typed(2, 300))
    h = cambiar(h, { a: 120 }, typed(3, 600))
    expect(deshacer(h).now.a).toBe(0)
    expect(deshacer(cambiar(h, { a: 5 }, typed(4, 5000))).now.a).toBe(120)
    expect(deshacer(cambiar(h, { b: 5 }, typed(4, 700))).now).toMatchObject({ a: 120, b: 0 })
  })
  it('dos clics seguidos son dos pasos', () => {
    const h = cambiar(cambiar(start, { a: 90 }, drag(1)), { a: 180 }, drag(2))
    expect(deshacer(h).now.a).toBe(90)
  })
  it('un cambio nuevo borra lo que se podía rehacer, y uno sin efecto no', () => {
    const back = deshacer(cambiar(start, { a: 1 }, drag(1)))
    expect(cambiar(back, { list: [] }, drag(2))).toBe(back)
    expect(cambiar(back, { b: 1 }, drag(2)).future).toEqual([])
  })
  it('un arrastre que vuelve al punto de partida no deja un paso vacío', () => {
    const h = cambiar(cambiar(start, { a: 1 }, drag(1)), { a: 0 }, drag(1))
    expect(hayPasado(h)).toBe(false)
    expect(deshacer(h)).toBe(h)
  })
  it('guarda como mucho 100 pasos', () => {
    let h = start
    for (let a = 1; a <= 150; a++) h = cambiar(h, { a }, drag(a))
    expect(h.past).toHaveLength(100)
    expect(h.past[0].a).toBe(50)
  })
})

describe('zoom y desplazamiento', () => {
  const box = { width: 800, height: 600 }
  it('acerca sin mover el punto señalado y respeta los límites', () => {
    const at = { x: 120, y: -80 }, from = { zoom: 2, x: 30, y: 10 }, to = acercar(from, 1.7, at)
    expect((at.x - to.x) / to.zoom).toBeCloseTo((at.x - from.x) / from.zoom)
    expect((at.y - to.y) / to.zoom).toBeCloseTo((at.y - from.y) / from.zoom)
    expect(acercar(from, 1000).zoom).toBe(ZOOM.max)
    expect(acercar(from, 0.0001).zoom).toBe(ZOOM.min)
  })
  it('no deja perder de vista el dibujo', () => {
    expect(mover(ENCAJADA, 5000, -5000, box)).toEqual({ zoom: 1, x: 400, y: -300 })
  })
  it('dibuja solo lo que se ve, y siempre todo lo que se ve', () => {
    expect(visible(700, 500, box, ENCAJADA)).toEqual({ left: 0, top: 0, width: 700, height: 500 })
    for (const x of [-7000, -1234, 0, 777, 6000]) {
      const w = 16000, v = visible(w, 12000, box, { zoom: 20, x, y: 0 })
      const start = (box.width - w) / 2 + x
      expect(v.width).toBeLessThan(box.width + 160 + 512 + 1)
      expect(v.left + start).toBeLessThanOrEqual(0)
      expect(v.left + v.width + start).toBeGreaterThanOrEqual(box.width)
    }
  })
})

describe('atajos', () => {
  const press = (key: string, mods = {}) => atajoDe({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })
  it('reconoce las combinaciones con ⌘ y con Ctrl', () => {
    expect(press('z', { metaKey: true })).toBe('undo')
    expect(press('Z', { metaKey: true, shiftKey: true })).toBe('redo')
    expect(press('y', { ctrlKey: true })).toBe('redo')
    expect(press('z')).toBe('zoom')
    expect(press('V')).toBe('size')
  })
  it('acepta + con o sin mayúsculas y deja el zoom del navegador', () => {
    expect(press('+')).toBe('zoomIn')
    expect(press('+', { shiftKey: true })).toBe('zoomIn')
    expect(press('+', { metaKey: true })).toBeUndefined()
    expect(press('0', { ctrlKey: true })).toBeUndefined()
    expect(press('constructor')).toBeUndefined()
  })
})

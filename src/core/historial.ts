/** Acción de quien usa el programa: un arrastre, un clic o una tecla. */
export interface Gesto {
  id: number
  /** Escribir o usar las flechas: varias pulsaciones seguidas cuentan como un solo cambio. */
  typed: boolean
  time: number
}
export interface Historial<T> {
  past: T[]
  now: T
  future: T[]
  /** Último cambio, para saber si el siguiente lo continúa. */
  last?: Gesto & { keys: string }
}

const LIMIT = 100
/** Pausa, en milisegundos, que separa dos cambios hechos con el teclado. */
const PAUSE = 800
const same = <T>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b)

export const historial = <T>(now: T): Historial<T> => ({ past: [], now, future: [] })

/** Aplica un cambio. Todo lo que ocurre en un mismo gesto se deshace de una vez. */
export function cambiar<T extends object>(h: Historial<T>, change: Partial<T>, gesto: Gesto): Historial<T> {
  const now = { ...h.now, ...change }
  if (same(now, h.now)) return h
  const keys = Object.keys(change).sort().join(), { last } = h
  const continues = last && (last.id === gesto.id
    || (last.typed && gesto.typed && last.keys === keys && gesto.time - last.time < PAUSE))
  return { past: continues ? h.past : [...h.past.slice(1 - LIMIT), h.now], now, future: [], last: { ...gesto, keys } }
}

/** Posición del último estado distinto del actual, o -1. Un arrastre que vuelve al inicio no deja paso que deshacer. */
const previous = <T>(h: Historial<T>) => h.past.findLastIndex((p) => !same(p, h.now))
export const hayPasado = <T>(h: Historial<T>) => previous(h) >= 0

export function deshacer<T>(h: Historial<T>): Historial<T> {
  const i = previous(h)
  return i < 0 ? h : { past: h.past.slice(0, i), now: h.past[i], future: [h.now, ...h.future] }
}

export function rehacer<T>(h: Historial<T>): Historial<T> {
  const [next, ...future] = h.future
  return next === undefined ? h : { past: [...h.past, h.now], now: next, future }
}

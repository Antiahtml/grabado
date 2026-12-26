/** Encuadre de una vista plana. Con `zoom` 1, el dibujo ocupa la ventana justa. */
export interface Camara {
  zoom: number
  /** Desplazamiento del centro del dibujo, en píxeles. */
  x: number
  y: number
}
export interface Caja { width: number; height: number }

export const ENCAJADA: Camara = { zoom: 1, x: 0, y: 0 }
export const ZOOM = { min: 0.25, max: 20 }
/** Aumento de cada paso con los botones o las teclas. */
export const PASO = 1.25

/** Cambia el zoom sin mover el punto `at`, medido desde el centro de la vista. */
export function acercar(c: Camara, factor: number, at: { x: number; y: number } = { x: 0, y: 0 }): Camara {
  const zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, c.zoom * factor)), k = zoom / c.zoom
  return { zoom, x: at.x - (at.x - c.x) * k, y: at.y - (at.y - c.y) * k }
}

/** Desplaza el dibujo sin que se pierda de vista. */
export function mover(c: Camara, dx: number, dy: number, box: Caja): Camara {
  const hold = (v: number, side: number) => Math.min((side * c.zoom) / 2, Math.max((-side * c.zoom) / 2, v))
  return { ...c, x: hold(c.x + dx, box.width), y: hold(c.y + dy, box.height) }
}

/** Lo que sobresale alrededor de la zona de encaje, en píxeles. */
const MARGEN = 80
/** El trozo dibujado crece a saltos, para no repintar con cada píxel de movimiento. */
const SALTO = 256

/** Parte visible de una hoja de `w` × `h` píxeles. Evita lienzos enormes con mucho zoom. */
export function visible(w: number, h: number, box: Caja, c: Camara) {
  const span = (side: number, room: number, shift: number) => {
    const start = (room - side) / 2 + shift
    const from = Math.max(0, Math.floor((-MARGEN - start) / SALTO) * SALTO)
    const to = Math.min(side, Math.ceil((room + MARGEN - start) / SALTO) * SALTO)
    return to > from ? [from, to - from] : [0, 0]
  }
  const [left, width] = span(w, box.width, c.x), [top, height] = span(h, box.height, c.y)
  return { left, top, width, height }
}

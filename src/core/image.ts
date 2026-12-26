import type { GrayImage } from './trace.ts'

export interface Tone { brightness: number; contrast: number; invert: boolean }

/** Pasa RGBA a grises sobre papel blanco y aplica brillo y contraste (de -100 a 100) e inversión. */
export function toGray(rgba: ArrayLike<number>, width: number, height: number, tone: Tone): GrayImage {
  const c = tone.contrast * 2.55
  const factor = (259 * (c + 255)) / (255 * (259 - c))
  const lut = Uint8ClampedArray.from({ length: 256 }, (_, v) => {
    const x = (v - 128) * factor + 128 + tone.brightness * 1.28
    return tone.invert ? 255 - x : x
  })
  const data = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    const a = rgba[j + 3] / 255
    const v = 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]
    data[i] = lut[Math.round(v * a + 255 * (1 - a))]
  }
  return { width, height, data }
}

/** Distancia de cada píxel al más cercano marcado (Felzenszwalb y Huttenlocher, 2012). */
export function distanceTo(marked: ArrayLike<number>, w: number, h: number): Float32Array {
  const INF = 1e12
  const d = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = marked[i] ? 0 : INF
  const n = Math.max(w, h)
  const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
  const pass = (start: number, step: number, length: number) => {
    let k = -1
    for (let q = 0; q < length; q++) {
      f[q] = d[start + q * step]
      if (f[q] >= INF) continue
      let s = -Infinity
      while (k >= 0) {
        s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]))
        if (s > z[k]) break
        k--
      }
      if (k < 0) s = -Infinity
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    if (k < 0) return
    for (let q = 0, i = 0; q < length; q++) {
      while (z[i + 1] < q) i++
      d[start + q * step] = (q - v[i]) ** 2 + f[v[i]]
    }
  }
  for (let x = 0; x < w; x++) pass(x, w, h)
  for (let y = 0; y < h; y++) pass(y * w, 1, w)
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i])
  return d
}

export interface ThinAreas {
  count: number
  /** 1 donde el detalle es más estrecho que el mínimo. */
  mask: Uint8Array
  /** Eje central de esos detalles, para poder engrosarlos. */
  ridge: Uint8Array
}

/** Busca en `ink` las partes más estrechas que `minWidth` píxeles, sin contar las esquinas. */
export function findThin(ink: Uint8Array, w: number, h: number, minWidth: number): ThinAreas {
  const r = minWidth / 2
  const mask = new Uint8Array(w * h), ridge = new Uint8Array(w * h)
  const depth = distanceTo(ink.map((v) => 1 - v), w, h)
  const core = new Uint8Array(w * h)
  for (let i = 0; i < core.length; i++) core[i] = depth[i] >= r ? 1 : 0
  const reach = distanceTo(core, w, h)
  const candidate = new Uint8Array(w * h)
  for (let i = 0; i < core.length; i++) candidate[i] = ink[i] && reach[i] > r ? 1 : 0

  // Al redondear una esquina también sobra un pellizco: se descarta por su tamaño.
  const minArea = Math.max(3, 0.6 * minWidth * minWidth)
  const stack: number[] = []
  let count = 0
  for (let i = 0; i < candidate.length; i++) {
    if (candidate[i] !== 1) continue
    const group = [i]
    candidate[i] = 2
    stack.push(i)
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p / w) | 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const q = ny * w + nx
        if (candidate[q] === 1) { candidate[q] = 2; stack.push(q); group.push(q) }
      }
    }
    if (group.length < minArea) continue
    count++
    for (const p of group) {
      mask[p] = 1
      const x = p % w, y = (p / w) | 0
      let top = true
      for (let dy = -1; dy <= 1 && top; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && depth[ny * w + nx] > depth[p]) { top = false; break }
      }
      if (top) ridge[p] = 1
    }
  }
  return { count, mask, ridge }
}

/** Binariza ampliando `s` veces con interpolación, para medir anchos con más precisión. */
function binarize(field: ArrayLike<number>, w: number, h: number, threshold: number, s: number): Uint8Array {
  const out = new Uint8Array(w * s * h * s)
  for (let y = 0; y < h * s; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) / s - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0
    for (let x = 0; x < w * s; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) / s - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0
      const v = (field[y0 * w + x0] * (1 - tx) + field[y0 * w + x1] * tx) * (1 - ty)
        + (field[y1 * w + x0] * (1 - tx) + field[y1 * w + x1] * tx) * ty
      out[y * w * s + x] = v < threshold ? 1 : 0
    }
  }
  return out
}

export interface DetailReport {
  /** Trazos más finos que el mínimo imprimible. */
  lines: number
  /** Blancos más estrechos que el mínimo, que pueden cegarse. */
  gaps: number
  /** 0 = correcto, 1 = trazo fino, 2 = blanco estrecho. */
  mask: Uint8Array
  /** Imagen con los trazos llevados al ancho mínimo; solo si se ha pedido. */
  thickened?: Float64Array
}

export function checkDetail(
  field: Float64Array, w: number, h: number, threshold: number, minWidth: number, thicken: boolean,
): DetailReport {
  const s = minWidth < 6 && w * h * 4 <= 12e6 ? 2 : 1
  const ink = binarize(field, w, h, threshold, s)
  const lines = findThin(ink, w * s, h * s, minWidth * s)
  const gaps = findThin(ink.map((v) => 1 - v), w * s, h * s, minWidth * s)
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h * s; y++) for (let x = 0; x < w * s; x++) {
    const from = y * w * s + x
    if (lines.mask[from]) mask[((y / s) | 0) * w + ((x / s) | 0)] = 1
    else if (gaps.mask[from]) mask[((y / s) | 0) * w + ((x / s) | 0)] ||= 2
  }
  let thickened: Float64Array | undefined
  if (thicken && lines.count) {
    thickened = field.slice()
    const d = distanceTo(lines.ridge, w * s, h * s)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) sum += d[(y * s + j) * w * s + x * s + i]
      const v = threshold + (sum / (s * s) / s - minWidth / 2) * 128
      const at = y * w + x
      thickened[at] = Math.min(thickened[at], Math.max(0, v))
    }
  }
  return { lines: lines.count, gaps: gaps.count, mask, thickened }
}

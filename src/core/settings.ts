import type { Point } from './geometry.ts'
import { DEFAULT_FIT } from './trace.ts'

/** Recorte en fracciones (0 a 1) de la imagen ya girada. */
export interface Crop { x: number; y: number; w: number; h: number }

export type Bar = [x1: number, y1: number, x2: number, y2: number]

export interface Settings {
  threshold: number
  brightness: number
  contrast: number
  /** Suavizado, en píxeles. */
  blur: number
  /** Error máximo del contorno, en píxeles. */
  tolerance: number
  /** Manchas y poros menores que esta superficie se eliminan, en mm². */
  minArea: number
  invert: boolean
  mirror: boolean
  /** Grados, en sentido horario. */
  rotation: number
  crop: Crop
  /** Lado mayor de la matriz, en milímetros. */
  longSide: number
  /** Rectángulo entero, silueta alrededor del dibujo o nada: solo las líneas. */
  baseStyle: 'full' | 'outline' | 'none'
  /** Lo que sobresale la base recortada alrededor del dibujo. */
  baseMargin: number
  /** Altura de las líneas cuando no hay base. */
  lineHeight: number
  /** Sin base: une los trozos sueltos por debajo de las líneas. */
  joinLoose: boolean
  /**
   * Uniones dibujadas a mano: los dos extremos, contados desde el centro de la imagen original y
   * divididos entre su lado mayor. Así siguen en su sitio al girar, recortar, reflejar o ampliar.
   */
  bars: Bar[]
  /** Ancho de las uniones dibujadas a mano, en milímetros. */
  barWidth: number
  /** Grosor de las uniones, automáticas o a mano. */
  joinHeight: number
  /** Sin base: los archivos salen con la cara que entinta contra la cama. */
  faceDown: boolean
  base: number
  relief: number
  /** Trazo más fino que se puede imprimir, en milímetros. */
  minWidth: number
  thicken: boolean
  /** Superficie de impresión y margen que se deja libre en cada lado, en milímetros. */
  bedWidth: number
  bedDepth: number
  bedMargin: number
  allowTurn: boolean
  cutMode: 'grid' | 'manual'
  /** Cortes manuales, en fracciones del ancho y del alto, de menor a mayor. */
  cutsX: number[]
  cutsY: number[]
  pins: boolean
  /** Lo que el agujero supera al diámetro del pasador. */
  pinClearance: number
  labels: boolean
}

export const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }

export const DEFAULTS: Settings = {
  threshold: 128, brightness: 0, contrast: 0, ...DEFAULT_FIT, minArea: 0.1,
  invert: false, mirror: true, rotation: 0, crop: FULL,
  longSide: 150, baseStyle: 'full', baseMargin: 3, lineHeight: 5, joinLoose: false, bars: [], barWidth: 6, joinHeight: 2, faceDown: false, base: 3, relief: 2, minWidth: 0.5, thicken: false,
  bedWidth: 256, bedDepth: 256, bedMargin: 5, allowTurn: true,
  cutMode: 'grid', cutsX: [], cutsY: [], pins: true, pinClearance: 0.2, labels: true,
}

/** Valores admitidos, tanto en los controles como al abrir un proyecto. */
export const LIMITS = {
  threshold: { min: 1, max: 254 }, brightness: { min: -100, max: 100 }, contrast: { min: -100, max: 100 },
  blur: { min: 0, max: 6 }, tolerance: { min: 0.1, max: 2 }, minArea: { min: 0, max: 10 }, rotation: { min: 0, max: 360 },
  longSide: { min: 20, max: 2000 }, baseMargin: { min: 1, max: 20 }, lineHeight: { min: 1, max: 45 }, joinHeight: { min: 0.6, max: 20 }, barWidth: { min: 2, max: 40 }, base: { min: 0.6, max: 30 }, relief: { min: 0.4, max: 15 }, minWidth: { min: 0.1, max: 3 },
  bedWidth: { min: 80, max: 1000 }, bedDepth: { min: 80, max: 1000 }, bedMargin: { min: 0, max: 25 }, pinClearance: { min: 0, max: 1 },
} as const

/** Las uniones dejan libre al menos el 40 % de la altura, para que no se entinten. */
export const jointHeight = (s: Settings) => Math.min(s.joinHeight, s.lineHeight * 0.6)

export const thickness = (s: Settings) => (s.baseStyle === 'none' ? s.lineHeight : s.base + s.relief)

export interface Size { width: number; height: number }

/** Tamaño del rectángulo que contiene la imagen una vez girada. */
export function rotatedSize({ width, height }: Size, degrees: number): Size {
  const a = (degrees * Math.PI) / 180
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
  return { width: Math.round(width * c + height * s), height: Math.round(width * s + height * c) }
}

export function cropPixels(rotated: Size, crop: Crop) {
  const x = Math.round(crop.x * rotated.width), y = Math.round(crop.y * rotated.height)
  return {
    x, y,
    width: Math.max(8, Math.min(rotated.width - x, Math.round(crop.w * rotated.width))),
    height: Math.max(8, Math.min(rotated.height - y, Math.round(crop.h * rotated.height))),
  }
}

/** Medidas de la matriz en milímetros, siempre con la proporción de la imagen recortada. */
export function plateSize(source: Size, s: Settings): Size {
  const { width, height } = cropPixels(rotatedSize(source, s.rotation), s.crop)
  const k = s.longSide / Math.max(width, height)
  return { width: width * k, height: height * k }
}

/** Paso entre un punto de la imagen original (como en `bars`) y uno de la matriz, en milímetros desde abajo a la izquierda. */
export function placement(source: Size, s: Settings) {
  const rotated = rotatedSize(source, s.rotation), area = cropPixels(rotated, s.crop), size = plateSize(source, s)
  const k = size.width / area.width, unit = Math.max(source.width, source.height), a = (s.rotation * Math.PI) / 180
  const cos = Math.cos(a), sin = Math.sin(a), cx = rotated.width / 2 - area.x, cy = rotated.height / 2 - area.y
  return {
    toPlate: ([u, v]: Point): Point => {
      const x = (cx + (u * cos - v * sin) * unit) * k, y = (cy + (u * sin + v * cos) * unit) * k
      return [s.mirror ? size.width - x : x, size.height - y]
    },
    toImage: ([x, y]: Point): Point => {
      const p = ((s.mirror ? size.width - x : x) / k - cx) / unit, q = ((size.height - y) / k - cy) / unit
      return [p * cos + q * sin, q * cos - p * sin]
    },
  }
}

/** Transformación que coloca la imagen original sobre su matriz de `width` píxeles de ancho, vista desde arriba a la izquierda. */
export function overPlate(source: Size, s: Settings, width: number, mirrored: boolean): [number, number, number, number, number, number] {
  const rotated = rotatedSize(source, s.rotation), area = cropPixels(rotated, s.crop), k = width / area.width
  const a = (s.rotation * Math.PI) / 180, cos = Math.cos(a) * k, sin = Math.sin(a) * k
  const cx = (rotated.width / 2 - area.x) * k, cy = (rotated.height / 2 - area.y) * k
  const x = cx - (source.width * cos - source.height * sin) / 2, y = cy - (source.width * sin + source.height * cos) / 2
  return mirrored ? [-cos, sin, sin, cos, width - x, y] : [cos, sin, -sin, cos, x, y]
}

/** Dibuja la imagen girada sobre blanco, desplazada para mostrar solo el recorte. */
export function drawRotated(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, bitmap: ImageBitmap,
  degrees: number, dx = 0, dy = 0, scale = 1,
) {
  const r = rotatedSize(bitmap, degrees)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, (r.width / 2 - dx) * scale, (r.height / 2 - dy) * scale)
  ctx.rotate((degrees * Math.PI) / 180)
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

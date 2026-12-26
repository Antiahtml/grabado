import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Loop } from '../core/geometry.ts'
import { overPlate, type Settings, type Size } from '../core/settings.ts'

/** Tamaño disponible para una vista, actualizado al cambiar la ventana. */
export function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setBox({ width: e.contentRect.width, height: e.contentRect.height }))
    watch.observe(ref.current!)
    return () => watch.disconnect()
  }, [])
  return [ref, box] as const
}

export const fit = (w: number, h: number, box: { width: number; height: number }) =>
  Math.max(0, Math.min(box.width / w, box.height / h))

/** Con más tramos que estos, repintar en cada paso del zoom iría a tirones. */
const PESADO = 4000
export const pesado = (loops: Loop[]) => loops.reduce((sum, l) => sum + l.length, 0) > PESADO

interface Trozo { left: number; top: number; width: number; height: number }
/** Pinta el trozo visible de una hoja de `w` píxeles de ancho. Los dibujos pesados se estiran al navegar y se repintan al parar. */
export function usePintura(ref: RefObject<HTMLCanvasElement | null>, w: number, part: Trozo, heavy: boolean, paint: (ctx: CanvasRenderingContext2D, dpr: number) => void, content: unknown[]) {
  const done = useRef<{ w: number; part: Trozo; content: unknown[] }>(undefined)
  const { left, top, width, height } = part
  useLayoutEffect(() => {
    const c = ref.current!, last = done.current
    const place = (p: Trozo, k: number) => {
      for (const side of ['left', 'top', 'width', 'height'] as const) c.style[side] = `${p[side] * k}px`
    }
    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio)
      place(part, 1)
      c.width = Math.round(width * dpr)
      c.height = Math.round(height * dpr)
      done.current = { w, part, content }
      if (width && height) paint(c.getContext('2d')!, dpr)
    }
    if (!heavy || !last?.part.width || last.content.some((x, i) => x !== content[i])) return draw()
    place(last.part, w / last.w)
    const wait = setTimeout(draw, 120)
    return () => clearTimeout(wait)
  }, [w, left, top, width, height, heavy, ...content])
}

/** Trazos y blancos demasiado finos, en rojo y azul, con la orientación de la imagen original. */
export function useSenales(mask: Uint8Array, size: Size) {
  return useMemo(() => {
    const c = document.createElement('canvas')
    c.width = size.width
    c.height = size.height
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(c.width, c.height)
    const colors = [0, 0xff2b2be0, 0xffd9691e] // ABGR: rojo y azul
    const px = new Uint32Array(img.data.buffer)
    for (let i = 0; i < mask.length; i++) if (mask[i]) px[i] = colors[mask[i]]
    ctx.putImageData(img, 0, 0)
    return c
  }, [mask, size])
}

/** Hoja de `w` × `h` píxeles de la que se pinta el trozo `part`. */
interface Hoja { w: number; h: number; part: Trozo; dpr: number }
export function pintarSenales(ctx: CanvasRenderingContext2D, senales: HTMLCanvasElement, { w, h, part, dpr }: Hoja, mirrored: boolean) {
  if (mirrored) ctx.setTransform(-1, 0, 0, 1, (w - part.left) * dpr, -part.top * dpr)
  else ctx.setTransform(1, 0, 0, 1, -part.left * dpr, -part.top * dpr)
  ctx.drawImage(senales, 0, 0, w * dpr, h * dpr)
}

/** Lado mayor de la copia en verde del original, para no gastar memoria con fotos enormes. */
const COPIA = 3000
/** Imagen original para la capa de debajo del relieve. Con `compare`, lo que debería entintar sale en verde. */
export function useOriginal(bitmap: ImageBitmap, shown: boolean, compare: boolean, invert: boolean) {
  return useMemo(() => {
    if (!shown || !compare) return shown ? bitmap : undefined
    const k = Math.min(1, COPIA / Math.max(bitmap.width, bitmap.height)), c = document.createElement('canvas')
    c.width = Math.round(bitmap.width * k)
    c.height = Math.round(bitmap.height * k)
    const ctx = c.getContext('2d')!
    const fill = (mode: GlobalCompositeOperation, color: string) => {
      ctx.globalCompositeOperation = mode
      ctx.fillStyle = color
      ctx.fillRect(0, 0, c.width, c.height)
    }
    fill('source-over', '#fff')
    ctx.drawImage(bitmap, 0, 0, c.width, c.height)
    fill('saturation', '#000')
    if (invert) fill('difference', '#fff')
    fill('screen', '#12a150')
    return c
  }, [bitmap, shown, compare, invert])
}
export function pintarOriginal(ctx: CanvasRenderingContext2D, image: ImageBitmap | HTMLCanvasElement, source: Size, s: Settings, { w, part, dpr }: Hoja, mirrored: boolean) {
  ctx.setTransform(dpr, 0, 0, dpr, -part.left * dpr, -part.top * dpr)
  ctx.transform(...overPlate(source, s, w, mirrored))
  // Así el blanco de la imagen deja ver lo que hay debajo.
  ctx.globalCompositeOperation = 'multiply'
  ctx.drawImage(image, 0, 0, source.width, source.height)
  ctx.globalCompositeOperation = 'source-over'
}

/** Contornos en milímetros listos para rellenar con la regla «evenodd». */
export function inkPath(loops: Loop[]) {
  const path = new Path2D()
  for (const loop of loops) {
    path.moveTo(...loop[0].p[0])
    for (const { line, p } of loop) {
      if (line) path.lineTo(...p[3])
      else path.bezierCurveTo(...p[1], ...p[2], ...p[3])
    }
    path.closePath()
  }
  return path
}

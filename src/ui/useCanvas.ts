import { useEffect, useRef, useState } from 'react'
import type { Loop } from '../core/geometry.ts'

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

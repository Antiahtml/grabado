import { useEffect, useMemo, useRef } from 'react'
import type { Result } from '../worker.ts'
import { t } from './textos/index.ts'
import { fit, inkPath, useBox } from './useCanvas.ts'

/** Dibuja lo que quedará en el papel, a partir de los mismos contornos que la matriz. */
export function VistaEstampa({ result, mirror, marks }: { result: Result; mirror: boolean; marks: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { size, loops, mask, maskSize } = result
  const k = fit(size.width, size.height, box)
  const w = size.width * k, h = size.height * k

  const ink = useMemo(() => inkPath(loops), [loops])

  const overlay = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = maskSize.width
    c.height = maskSize.height
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(c.width, c.height)
    const colors = [0, 0xff2b2be0, 0xffd9691e] // ABGR: rojo y azul
    const px = new Uint32Array(img.data.buffer)
    for (let i = 0; i < mask.length; i++) if (mask[i]) px[i] = colors[mask[i]]
    ctx.putImageData(img, 0, 0)
    return c
  }, [mask, maskSize])

  useEffect(() => {
    if (!w || !h) return
    const dpr = Math.min(2, devicePixelRatio), c = canvas.current!, ctx = c.getContext('2d')!
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    // La estampa es siempre el reflejo de la matriz.
    const s = k * dpr
    ctx.setTransform(-s, 0, 0, -s, c.width, c.height)
    ctx.fillStyle = '#161616'
    ctx.fill(ink, 'evenodd')
    if (marks) {
      if (mirror) ctx.setTransform(1, 0, 0, 1, 0, 0)
      else ctx.setTransform(-1, 0, 0, 1, c.width, 0)
      ctx.drawImage(overlay, 0, 0, c.width, c.height)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }, [ink, overlay, marks, mirror, w, h, k])

  return (
    <div className="lienzo" ref={ref}>
      <div className="hoja" style={{ width: w, height: h }}>
        <canvas ref={canvas} role="img" aria-label={t.printAlt} />
      </div>
    </div>
  )
}

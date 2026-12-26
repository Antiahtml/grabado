import { useMemo, useRef } from 'react'
import type { Settings } from '../core/settings.ts'
import type { Result } from '../worker.ts'
import { visible } from './camara.ts'
import type { Capas } from './capas.tsx'
import { Lienzo, type Encuadre } from './Lienzo.tsx'
import { t } from './textos/index.ts'
import { fit, inkPath, pesado, pintarOriginal, pintarSenales, useBox, useOriginal, usePintura, useSenales } from './useCanvas.ts'

/** Dibuja lo que quedará en el papel, a partir de los mismos contornos que la matriz. */
export function VistaEstampa({ result, bitmap, settings, layers, encuadre }: { result: Result; bitmap: ImageBitmap; settings: Settings; layers: Capas; encuadre: Encuadre }) {
  const [ref, box] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { size, loops, mask, maskSize } = result
  const k = fit(size.width, size.height, box) * encuadre.camara.zoom
  const w = size.width * k, h = size.height * k
  const part = visible(w, h, box, encuadre.camara)

  const ink = useMemo(() => inkPath(loops), [loops])

  const senales = useSenales(mask, maskSize)
  const original = useOriginal(bitmap, layers.original, layers.relief, settings.invert)

  const heavy = useMemo(() => pesado(loops), [loops])
  usePintura(canvas, w, part, heavy, (ctx, dpr) => {
    const c = ctx.canvas, hoja = { w, h, part, dpr }
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    // La estampa es siempre el reflejo de la matriz.
    if (original) pintarOriginal(ctx, original, bitmap, settings, hoja, !settings.mirror)
    if (layers.relief) {
      const s = k * dpr
      ctx.setTransform(-s, 0, 0, -s, (w - part.left) * dpr, (h - part.top) * dpr)
      ctx.fillStyle = '#161616'
      ctx.fill(ink, 'evenodd')
    }
    if (layers.notices) pintarSenales(ctx, senales, hoja, !settings.mirror)
  }, [ink, senales, original, layers.relief, layers.notices, settings.mirror, original && settings.rotation, original && settings.crop])

  return (
    <Lienzo encuadre={encuadre} fitRef={ref}>
      <div className="hoja" style={{ width: w, height: h }}>
        <canvas ref={canvas} role="img" aria-label={t.printAlt} />
      </div>
    </Lienzo>
  )
}

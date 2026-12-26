import { useRef, type PointerEvent } from 'react'
import { drawRotated, rotatedSize, type Crop, type Settings } from '../core/settings.ts'
import { visible } from './camara.ts'
import { Lienzo, type Encuadre } from './Lienzo.tsx'
import { t } from './textos/index.ts'
import { fit, useBox, usePintura } from './useCanvas.ts'

const MIN = 0.05
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const

export function VistaRecorte({ bitmap, settings, onCrop, encuadre }: { bitmap: ImageBitmap; settings: Settings; onCrop: (c: Crop) => void; encuadre: Encuadre }) {
  const [ref, box] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; crop: Crop; corner: number }>(undefined)
  const size = rotatedSize(bitmap, settings.rotation)
  const k = fit(size.width, size.height, box) * encuadre.camara.zoom
  const w = size.width * k, h = size.height * k
  const part = visible(w, h, box, encuadre.camara)
  const { crop } = settings

  usePintura(canvas, w, part, false, (ctx, dpr) => {
    drawRotated(ctx, bitmap, settings.rotation, part.left / k, part.top / k, k * dpr)
  }, [bitmap, settings.rotation])

  const start = (corner: number) => (e: PointerEvent) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, crop, corner }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) / w, dy = (e.clientY - d.y) / h, c = d.crop
    if (d.corner < 0) {
      onCrop({ ...c, x: Math.min(1 - c.w, Math.max(0, c.x + dx)), y: Math.min(1 - c.h, Math.max(0, c.y + dy)) })
      return
    }
    const [right, bottom] = CORNERS[d.corner]
    let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h
    if (right) x1 = Math.min(1, Math.max(x0 + MIN, x1 + dx)); else x0 = Math.max(0, Math.min(x1 - MIN, x0 + dx))
    if (bottom) y1 = Math.min(1, Math.max(y0 + MIN, y1 + dy)); else y0 = Math.max(0, Math.min(y1 - MIN, y0 + dy))
    onCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
  }
  const end = () => { drag.current = undefined }
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }

  return (
    <Lienzo encuadre={encuadre} fitRef={ref}>
      <div className="hoja" style={{ width: w, height: h }}>
        <canvas ref={canvas} role="img" aria-label={t.originalAlt} />
        <div
          className="recorte"
          style={{ left: crop.x * w, top: crop.y * h, width: crop.w * w, height: crop.h * h }}
          onPointerDown={start(-1)} {...handlers}
        >
          {CORNERS.map(([x, y], i) => (
            <span
              key={i} className="esquina" title={t.cropCorner(t.corner[i])}
              style={{ left: `${x * 100}%`, top: `${y * 100}%`, cursor: x === y ? 'nwse-resize' : 'nesw-resize' }}
              onPointerDown={start(i)} {...handlers}
            />
          ))}
        </div>
      </div>
    </Lienzo>
  )
}

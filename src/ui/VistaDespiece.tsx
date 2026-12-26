import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Point } from '../core/geometry.ts'
import { spotForCut, type Division } from '../core/division.ts'
import type { Settings, Size } from '../core/settings.ts'
import type { Result } from '../worker.ts'
import { visible } from './camara.ts'
import type { Capas } from './capas.tsx'
import { Lienzo, type Encuadre } from './Lienzo.tsx'
import { t } from './textos/index.ts'
import { fit, inkPath, pesado, pintarOriginal, pintarSenales, useBox, useOriginal, usePintura, useSenales } from './useCanvas.ts'

export type Axis = 'x' | 'y'
export type Tool = Axis | 'size' | 'join'
/** Unión hecha a mano, en milímetros desde abajo a la izquierda. */
export interface Bar { a: Point; b: Point }
/** Longitud mínima, en milímetros, para no crear uniones con un clic suelto. */
const MIN_BAR = 2
/** Esquinas: derecha e izquierda, abajo y arriba. */
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const
/** Distancia, en píxeles, a la que el tamaño se ajusta solo a la cama. */
const SNAP = 8
interface Props {
  result: Result
  bitmap: ImageBitmap
  settings: Settings
  layers: Capas
  size: Size
  division: Division
  /** Solo se pueden mover los cortes manuales. `mm` se mide desde la izquierda o desde abajo. */
  onMove?: (axis: Axis, index: number, mm: number) => void
  onRemove: (axis: Axis, index: number) => void
  /** Sentido del corte nuevo que sigue al puntero, o tiradores para cambiar el tamaño. */
  tool?: Tool
  bed: Size
  /** Ampliación con la que la matriz ocupa la cama justa, sin dividirse. */
  bedScale: number
  /** Multiplica el tamaño actual, manteniendo la proporción. */
  onScale: (factor: number) => void
  onPlace: (axis: Axis, mm: number) => void
  bars: Bar[]
  barWidth: number
  /** Uniones que no tocan ninguna línea. */
  idle: number[]
  /** Cambia la unión `index`; la añade si no existía y la quita sin `bar`. */
  onBar: (index: number, bar?: Bar) => void
  /** Unión elegida, para poder quitarla sin teclado. */
  picked?: number
  onPick: (index?: number) => void
  encuadre: Encuadre
}

/** Matriz vista por la cara que entinta, con los cortes, los códigos y los pasadores. */
export function VistaDespiece({ result, bitmap, settings, layers, size, division, onMove, onRemove, tool: chosen, bed, bedScale, onScale, onPlace, bars, barWidth, idle, onBar, picked, onPick, encuadre }: Props) {
  const [ref, box] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const grip = useRef(0)
  const pressed = useRef(false)
  const [ghost, setGhost] = useState<number>()
  const tool = chosen === 'size' || chosen === 'join' ? undefined : chosen
  const joining = chosen === 'join'
  const [draft, setDraft] = useState<Bar>()
  const held = useRef<{ from: Point; bar: Bar }>(undefined)
  const resizing = chosen === 'size'
  /** Al arrastrar una esquina: escala de la vista, y medida y distancia al centro iniciales. */
  const [drag, setDrag] = useState<{ k: number; width: number; reach: number; cx: number; cy: number; ux: number; uy: number }>()
  const turned = division.pieces.every((p) => p.turned)
  const bw = turned ? bed.height : bed.width, bh = turned ? bed.width : bed.height
  // Caben siempre la matriz y la cama. Durante el arrastre la vista se aleja si hace falta, pero no se acerca.
  const room = fit(Math.max(size.width, bw), Math.max(size.height, bh), box) * encuadre.camara.zoom
  const k = drag ? Math.min(drag.k, room) : room
  const w = size.width * k, h = size.height * k
  const part = visible(w, h, box, encuadre.camara)
  const ink = useMemo(() => inkPath(result.loops), [result.loops])
  const base = useMemo(() => result.base && inkPath(result.base), [result.base])
  const loose = useMemo(() => inkPath(result.loose.flat()), [result.loose])
  const plateWidth = result.size.width
  const senales = useSenales(result.mask, result.maskSize)
  const original = useOriginal(bitmap, layers.original, layers.relief, settings.invert)

  const heavy = useMemo(() => pesado(result.loops), [result.loops])
  usePintura(canvas, w, part, heavy, (ctx, dpr) => {
    const s = (w * dpr) / plateWidth, hoja = { w, h, part, dpr }
    const inPlate = () => ctx.setTransform(s, 0, 0, -s, -part.left * dpr, (h - part.top) * dpr)
    inPlate()
    if (base) {
      ctx.fillStyle = '#fff'
      ctx.fill(base, 'evenodd')
      ctx.strokeStyle = '#1a1a1a'
      ctx.lineWidth = 1.5 / (s / dpr)
      ctx.stroke(base)
    }
    if (original) pintarOriginal(ctx, original, bitmap, settings, hoja, settings.mirror)
    inPlate()
    if (layers.relief) {
      ctx.fillStyle = result.baseStyle === 'none' ? '#4a4a4a' : '#a3a3a3'
      ctx.fill(ink, 'evenodd')
    }
    if (layers.notices) {
      ctx.fillStyle = '#e8590c'
      ctx.fill(loose, 'evenodd')
      pintarSenales(ctx, senales, hoja, settings.mirror)
    }
  }, [ink, base, loose, senales, original, layers.relief, layers.notices, result.baseStyle, plateWidth, settings.mirror, original && settings.rotation, original && settings.crop])

  const cuts = [
    ...division.cutsX.map((at, index) => ({ axis: 'x' as const, index, at, px: at * k, from: at, max: size.width })),
    ...division.cutsY.map((at, index) => ({ axis: 'y' as const, index, at, px: h - at * k, from: size.height - at, max: size.height })),
  ]
  const clamp = ([x, y]: Point): Point => [Math.min(size.width, Math.max(0, x)), Math.min(size.height, Math.max(0, y))]
  const place = (e: PointerEvent): Point => {
    const r = svg.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / k, (r.bottom - e.clientY) / k]
  }
  const tooShort = ({ a, b }: Bar) => Math.hypot(a[0] - b[0], a[1] - b[1]) < MIN_BAR
  const joiningHandlers = joining && {
    onPointerDown: (e: PointerEvent) => {
      if (e.button || (e.target as Element).closest('.refuerzo')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      const at = clamp(place(e))
      setDraft({ a: at, b: at })
    },
    onPointerMove: (e: PointerEvent) => { if (draft) setDraft({ ...draft, b: clamp(place(e)) }) },
    onPointerUp: (e: PointerEvent) => {
      if (!draft) return
      const bar = { ...draft, b: clamp(place(e)) }
      setDraft(undefined)
      if (tooShort(bar)) return
      onBar(bars.length, bar)
      onPick(bars.length)
    },
    onPointerCancel: () => setDraft(undefined),
  }
  /** Mueve una unión entera o solo un extremo, sin salirse de la matriz. */
  const shifted = ({ a, b }: Bar, part: 'a' | 'b' | 'all', dx: number, dy: number): Bar => {
    if (part !== 'all') {
      const next = part === 'a' ? { a: clamp([a[0] + dx, a[1] + dy]), b } : { a, b: clamp([b[0] + dx, b[1] + dy]) }
      return tooShort(next) ? { a, b } : next
    }
    const x = Math.min(size.width - Math.max(a[0], b[0]), Math.max(-Math.min(a[0], b[0]), dx))
    const y = Math.min(size.height - Math.max(a[1], b[1]), Math.max(-Math.min(a[1], b[1]), dy))
    return { a: [a[0] + x, a[1] + y], b: [b[0] + x, b[1] + y] }
  }
  const barHandlers = (index: number, bar: Bar, part: 'a' | 'b' | 'all') => ({
    onFocus: () => onPick(index),
    onPointerDown: (e: PointerEvent) => {
      if (e.button) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      onPick(index)
      held.current = { from: place(e), bar }
    },
    onPointerMove: (e: PointerEvent) => {
      if (!held.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
      const [x, y] = place(e), { from, bar: start } = held.current
      onBar(index, shifted(start, part, x - from[0], y - from[1]))
    },
    onPointerUp: () => { held.current = undefined },
    onPointerCancel: () => { held.current = undefined },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        return onBar(index)
      }
      const d = { ArrowLeft: [-1, 0], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowUp: [0, 1] }[e.key]
      if (!d) return
      e.preventDefault()
      const far = e.shiftKey ? 10 : 1
      onBar(index, shifted(bar, part, d[0] * far, d[1] * far))
    },
  })
  const screen = ({ a, b }: Bar) => ({ x1: a[0] * k, y1: h - a[1] * k, x2: b[0] * k, y2: h - b[1] * k })
  const pointer = (axis: Axis, e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    return axis === 'x' ? (e.clientX - r.left) / k : (r.bottom - e.clientY) / k
  }

  /** Milímetros enteros, contados desde la izquierda o desde arriba. */
  const whole = (axis: Axis, mm: number) => (axis === 'x' ? Math.round(mm) : size.height - Math.round(size.height - mm))
  /** Sitio para el corte nuevo bajo el puntero. */
  const spot = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    if (!tool || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return undefined
    const mm = pointer(tool, e)
    return tool === 'x'
      ? spotForCut(division.cutsX.map((c) => c / size.width), whole(tool, mm), size.width)
      : spotForCut(division.cutsY.map((c) => c / size.height), whole(tool, mm), size.height)
  }
  const onCut = (e: PointerEvent) => Boolean((e.target as Element).closest('.corte'))
  const placing = tool && {
    onPointerDown: (e: PointerEvent) => {
      if (onCut(e) || e.button) return
      pressed.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
      setGhost(spot(e))
    },
    onPointerMove: (e: PointerEvent) => setGhost(!pressed.current && (onCut(e) || e.buttons) ? undefined : spot(e)),
    onPointerUp: (e: PointerEvent) => {
      const at = pressed.current ? spot(e) : undefined
      pressed.current = false
      setGhost(undefined)
      if (at !== undefined) onPlace(tool, at)
    },
    onPointerCancel: () => {
      pressed.current = false
      setGhost(undefined)
    },
    onPointerLeave: () => { if (!pressed.current) setGhost(undefined) },
  }
  const grab = (x: number, y: number) => (e: PointerEvent) => {
    if (e.button) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const r = svg.current!.getBoundingClientRect(), long = Math.hypot(w, h)
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2, ux = ((x ? 1 : -1) * w) / long, uy = ((y ? 1 : -1) * h) / long
    setDrag({ k, width: size.width, cx, cy, ux, uy, reach: (e.clientX - cx) * ux + (e.clientY - cy) * uy })
  }
  const stretch = (e: PointerEvent) => {
    if (!drag) return
    const reach = (e.clientX - drag.cx) * drag.ux + (e.clientY - drag.cy) * drag.uy
    const width = Math.max(0.01, (drag.width * reach) / drag.reach), whole = size.width * bedScale
    onScale(Math.abs(width - whole) * k < SNAP ? bedScale : width / size.width)
  }
  const release = () => setDrag(undefined)
  const nudge = (e: KeyboardEvent) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
    if (!d) return
    e.preventDefault()
    onScale((size.width + d * (e.shiftKey ? 10 : 1)) / size.width)
  }

  const guide = tool && ghost !== undefined && (tool === 'x'
    ? { line: { x1: ghost * k, x2: ghost * k, y1: 0, y2: h }, x: ghost * k + (ghost * k > w / 2 ? -8 : 8), y: h - 12, end: ghost * k > w / 2, from: ghost }
    : { line: { x1: 0, x2: w, y1: h - ghost * k, y2: h - ghost * k }, x: w - 8, y: h - ghost * k + (h - ghost * k < 30 ? 20 : -8), end: true, from: size.height - ghost })

  return (
    <Lienzo encuadre={encuadre} fitRef={ref}>
      {layers.bed && <div className="cama" style={{ width: bw * k, height: bh * k }} />}
      <div className={`hoja ${resizing ? 'ajustando' : ''} ${result.baseStyle === 'full' ? '' : 'calada'}`} style={{ width: w, height: h }}>
        <canvas ref={canvas} aria-hidden="true" />
        <svg ref={svg} className={tool || joining ? 'despiece cortando' : 'despiece'} {...placing} {...joiningHandlers} width={w} height={h} role="group" aria-label={t.piecesAlt(division.pieces.length)}>
          {layers.cuts && division.pieces.map((p) => {
            const pw = p.width * k, ph = p.height * k, x = p.x * k, y = h - (p.y + p.height) * k
            const font = Math.min(22, pw / 3, ph / 2)
            const small = Math.min(12, pw / 9)
            const roomy = pw > 90 && ph > 52
            return (
              <g key={p.code} className={p.fits ? 'pieza' : 'pieza no-cabe'}>
                <rect x={x} y={y} width={pw} height={ph} />
                <text x={x + pw / 2} y={y + ph / 2 - (roomy ? 6 : -font / 3)} fontSize={font} fontWeight="700">{p.code}</text>
                {roomy && <text x={x + pw / 2} y={y + ph / 2 + 13} fontSize={small}>{t.pieceSize(p.width, p.height)}</text>}
                {roomy && p.turned && ph > 72 && <text x={x + pw / 2} y={y + ph / 2 + 29} fontSize={small}>{t.turned}</text>}
              </g>
            )
          })}
          {layers.cuts && division.pins.map((p, i) => {
            const d = division.depth * k, x = p.x * k, y = h - p.y * k
            return p.vertical
              ? <line key={i} className="pasador" x1={x} x2={x} y1={y - d} y2={y + d} />
              : <line key={i} className="pasador" x1={x - d} x2={x + d} y1={y} y2={y} />
          })}
          {layers.cuts && cuts.map(({ axis, index, at, px, from, max }) => {
            const line = axis === 'x' ? { x1: px, x2: px, y1: 0, y2: h } : { x1: 0, x2: w, y1: px, y2: px }
            const number = axis === 'x' ? index + 1 : division.cutsY.length - index
            const step = (e: KeyboardEvent) => {
              if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault()
                return onRemove(axis, index)
              }
              const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
              if (!d) return
              e.preventDefault()
              onMove!(axis, index, at + d * (e.shiftKey ? 10 : 1))
            }
            return (
              <g key={axis + index} className={`corte ${axis}`} {...(onMove && {
                tabIndex: 0, role: 'slider', 'aria-label': t.cutName(axis, number),
                'aria-orientation': axis === 'x' ? 'horizontal' : 'vertical',
                'aria-valuemin': 0, 'aria-valuemax': Math.round(max), 'aria-valuenow': Math.round(from),
                'aria-valuetext': t.cutAt(axis, from), onKeyDown: step,
                onPointerDown: (e: PointerEvent) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  grip.current = at - pointer(axis, e)
                },
                onPointerMove: (e: PointerEvent) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(axis, index, whole(axis, pointer(axis, e) + grip.current))
                },
              })}>
                <line {...line} />
                {onMove && <line className="agarre" {...line} />}
                {onMove && <circle cx={axis === 'x' ? px : 12} cy={axis === 'x' ? 12 : px} r="7" />}
              </g>
            )
          })}
          {joining && bars.map((bar, i) => (
            <g key={i} className={`refuerzo ${idle.includes(i) ? 'suelto' : ''} ${picked === i ? 'elegido' : ''}`}>
              <line {...screen(bar)} strokeWidth={Math.max(barWidth * k, 12)} tabIndex={0} role="button" aria-label={t.barName(i + 1)} {...barHandlers(i, bar, 'all')} />
              {(['a', 'b'] as const).map((end, n) => (
                <g key={end} className="extremo" tabIndex={0} role="button" aria-label={t.barEnd(i + 1, n + 1)} {...barHandlers(i, bar, end)}>
                  <circle className="agarre" cx={bar[end][0] * k} cy={h - bar[end][1] * k} />
                  <circle cx={bar[end][0] * k} cy={h - bar[end][1] * k} r="6" />
                </g>
              ))}
            </g>
          ))}
          {draft && <g className="refuerzo" aria-hidden="true"><line {...screen(draft)} strokeWidth={Math.max(barWidth * k, 12)} /></g>}
          {guide && (
            <g className="corte-nuevo" aria-hidden="true">
              <line {...guide.line} />
              <text x={guide.x} y={guide.y} fontSize="14" className={guide.end ? 'fin' : ''}>{t.cutAt(tool!, guide.from)}</text>
            </g>
          )}
        </svg>
        {resizing && CORNERS.map(([x, y], i) => (
          <span
            key={i} className="esquina tirador" style={{ left: `${x * 100}%`, top: `${y * 100}%`, cursor: x === y ? 'nwse-resize' : 'nesw-resize' }}
            onPointerDown={grab(x, y)} onPointerMove={stretch} onPointerUp={release} onPointerCancel={release}
            {...(i === 3 ? {
              tabIndex: 0, role: 'slider', 'aria-label': t.toolSize, 'aria-valuenow': Math.round(size.width),
              'aria-valuetext': t.pieceSize(size.width, size.height), onKeyDown: nudge,
            } : { 'aria-hidden': true })}
          />
        ))}
        {drag && <span className="etiqueta viva">{t.pieceSize(size.width, size.height)}</span>}
      </div>
      {layers.bed && (
        <div className="cama-borde" style={{ width: bw * k, height: bh * k }}>
          <span className="etiqueta">{t.bedSize(bed.width, bed.height)}</span>
        </div>
      )}
    </Lienzo>
  )
}
